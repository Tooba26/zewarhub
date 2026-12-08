import { randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_SAVED_LOOKS,
  OUTFIT_CUSTOMER_DAILY,
  OUTFIT_GUEST_DAILY,
  OUTFIT_PHOTO_HOURS,
  PIECE_SLOTS,
  RETAKE_REASONS,
  confirmOutfitSchema,
  createOutfitSchema,
  outfitAnalysisSchema,
  outfitProfileSchema,
  storedMatchSchema,
  type ConfirmOutfit,
  type CreateOutfit,
  type MatchLook,
  type MatchPiece,
  type OutfitMatch,
  type OutfitTicket,
  type OutfitView,
  type PieceSlot,
  type RetakeReason,
  type SaveOutfitLook,
  type StoredMatch,
  type StoredPiece,
  type PublicTryOn,
} from '@zewarhub/contracts';
import type { Redis } from 'ioredis';
import type { Prisma } from '../../generated/prisma/client.js';
import { AUTH_VALKEY } from '../../platform/auth/auth.tokens.js';
import { consumeRateLimit } from '../../platform/auth/rate-limit-storage.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { FieldCrypto } from '../../platform/crypto/field-crypto.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { VIEW_SECONDS } from '../media/media-view.js';
import { CAPTCHA, type CaptchaVerifier } from '../reports/captcha.js';
import { ProductCards } from '../storefront/product-cards.js';
import {
  hashOutfitKey,
  outfitPhotoKey,
  outfitQuarantineKey,
  type OutfitOwner,
} from './outfit-keys.js';
import { TryOnView } from '../try-on/try-on.service.js';
import { confirmedProfile } from './outfit-rules.js';

const UPLOAD_WINDOW_SECONDS = 10 * 60;
const DAY_SECONDS = 24 * 60 * 60;
/** Times one outfit can be matched again after changes, so one photo cannot run up a bill. */
export const MATCHES_PER_OUTFIT = 5;

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');
const isSlot = (s: string): s is PieceSlot => (PIECE_SLOTS as readonly string[]).includes(s);
const isRetake = (s: string | null): s is RetakeReason =>
  s !== null && (RETAKE_REASONS as readonly string[]).includes(s);

/** Who is asking: a signed-in customer, a browser holding an outfit's key, or both. */
export type Viewer = OutfitOwner;

type OutfitRow = Prisma.OutfitAnalysisGetPayload<{
  include: { matches: { orderBy: { createdAt: 'desc' }; take: 1 } };
}>;

/**
 * Outfit matching in the API: taking the photo and description, showing what was understood,
 * recording what the customer confirmed, and showing the match. Nothing here calls a model; the
 * worker does. Every query runs as the outfit's owner, so row-level security keeps each outfit to
 * the customer or browser that made it.
 */
@Injectable()
export class OutfitsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly outbox: OutboxService,
    private readonly cards: ProductCards,
    private readonly tryOn: TryOnView,
    private readonly crypto: FieldCrypto,
    @Inject(CAPTCHA) private readonly captcha: CaptchaVerifier,
    @Inject(AUTH_VALKEY) private readonly valkey: Redis,
    @InjectEnv() private readonly env: Env,
  ) {}

  private payload(viewer: Viewer, outfitId: string) {
    return { outfitId, userId: viewer.userId ?? null, guestKey: viewer.guestKey ?? null };
  }

  /**
   * The outfit, if it is the viewer's. A customer who signed in while their browser held the key
   * takes the outfit into their account here, so it shows in their history and can be saved.
   */
  private async owned(tx: TenantTx, viewer: Viewer, id: string): Promise<OutfitRow> {
    if (!viewer.userId && !viewer.guestKey) throw notFound();
    const include = { matches: { orderBy: { createdAt: 'desc' as const }, take: 1 } };
    const row = await tx.outfitAnalysis.findFirst({ where: { id }, include });
    if (!row) throw notFound();
    if (viewer.userId && row.userId === null) {
      return tx.outfitAnalysis.update({
        where: { id },
        data: { userId: viewer.userId, guestKey: null },
        include,
      });
    }
    return row;
  }

  /** Who the outfit belongs to after `owned`, for jobs that act as its owner. */
  private ownerOf(viewer: Viewer): Viewer {
    return viewer.userId ? { userId: viewer.userId } : { guestKey: viewer.guestKey };
  }

  // ---- Limits -------------------------------------------------------------------------------------

  private async limit(viewer: Viewer, ip: string | undefined): Promise<void> {
    const tooMany = (detail: string) =>
      new AppException('AI_LIMIT_REACHED', 429, 'Daily limit reached', detail);
    const who = viewer.userId
      ? `user:${viewer.userId}`
      : `address:${this.crypto.blindIndex('REPORT_SOURCE', ip ?? 'unknown')}`;
    const own = await consumeRateLimit(this.valkey, `ratelimit:outfit:${who}`, {
      window: DAY_SECONDS,
      max: viewer.userId ? OUTFIT_CUSTOMER_DAILY : OUTFIT_GUEST_DAILY,
    });
    if (!own.allowed) {
      throw tooMany(
        viewer.userId
          ? 'You have matched as many outfits as one day allows. Try again tomorrow.'
          : 'Sign in to match more outfits today.',
      );
    }
    // A ceiling on what all customers together can spend on the model in a day.
    const all = await consumeRateLimit(this.valkey, 'ratelimit:outfit:all', {
      window: DAY_SECONDS,
      max: this.env.OUTFIT_DAILY_LIMIT,
    });
    if (!all.allowed) {
      throw tooMany('Outfit matching is busy today. Please try again tomorrow.');
    }
  }

  // ---- Starting -----------------------------------------------------------------------------------

  async create(
    signedIn: string | undefined,
    raw: CreateOutfit,
    ip: string | undefined,
  ): Promise<OutfitTicket> {
    const input = createOutfitSchema.parse(raw);
    if (this.env.OUTFIT_DAILY_LIMIT === 0) {
      throw new AppException('AI_UNAVAILABLE', 503, 'Outfit matching is turned off');
    }
    let key: string | null = null;
    let viewer: Viewer;
    if (signedIn) {
      viewer = { userId: signedIn };
    } else {
      if (!input.captcha || !(await this.captcha.verify(input.captcha, ip))) {
        throw new AppException(
          'CAPTCHA_FAILED',
          400,
          'Check failed',
          'Complete the check and try again.',
        );
      }
      key = randomBytes(32).toString('base64url');
      viewer = { guestKey: hashOutfitKey(key) };
    }
    await this.limit(viewer, ip);

    const id = randomUUID();
    const description = input.description ? input.description : null;
    await this.tenantDb.run(viewer, async (tx) => {
      await tx.outfitAnalysis.create({
        data: {
          id,
          userId: viewer.userId ?? null,
          guestKey: viewer.guestKey ?? null,
          status: input.photo ? 'AWAITING_UPLOAD' : 'ANALYSING',
          locale: input.locale,
          description,
          photoType: input.photo?.contentType ?? null,
          photoBytes: input.photo?.sizeBytes ?? null,
          occasion: input.occasion ?? null,
          budgetMinor: input.budgetMinor === undefined ? null : BigInt(input.budgetMinor),
          slots: input.slots,
          expiresAt: new Date(Date.now() + OUTFIT_PHOTO_HOURS * 60 * 60 * 1000),
        },
      });
      if (!input.photo) {
        await this.outbox.enqueue(tx, 'ai.outfit-analyse', this.payload(viewer, id));
      }
    });
    if (!input.photo) return { id, key, upload: null };
    const post = await this.storage.presignUpload(
      outfitQuarantineKey(id),
      input.photo.contentType,
      input.photo.sizeBytes,
      UPLOAD_WINDOW_SECONDS,
    );
    return {
      id,
      key,
      upload: {
        url: post.url,
        fields: post.fields,
        expiresAt: new Date(Date.now() + UPLOAD_WINDOW_SECONDS * 1000).toISOString(),
      },
    };
  }

  /** Called after the browser's upload. The photo is checked and read in the background. */
  async uploaded(viewer: Viewer, id: string): Promise<OutfitView> {
    const size = await this.storage.size('quarantine', outfitQuarantineKey(id));
    const row = await this.tenantDb.run(viewer, async (tx) => {
      const outfit = await this.owned(tx, viewer, id);
      if (outfit.status !== 'AWAITING_UPLOAD') return outfit;
      if (size === null) {
        throw new AppException('CONFLICT', 409, 'Upload not received', 'Upload the photo first.');
      }
      if (size > (outfit.photoBytes ?? 0)) {
        await this.storage.remove('quarantine', outfitQuarantineKey(id));
        return tx.outfitAnalysis.update({
          where: { id },
          data: { status: 'NEEDS_RETAKE', retakeReason: 'UNREADABLE', updatedAt: new Date() },
          include: { matches: { orderBy: { createdAt: 'desc' }, take: 1 } },
        });
      }
      await this.outbox.enqueue(tx, 'ai.outfit-analyse', this.payload(this.ownerOf(viewer), id));
      return tx.outfitAnalysis.update({
        where: { id },
        data: { status: 'ANALYSING', updatedAt: new Date() },
        include: { matches: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });
    });
    return this.view(viewer, row);
  }

  // ---- Reading ------------------------------------------------------------------------------------

  async get(viewer: Viewer, id: string): Promise<OutfitView> {
    const row = await this.tenantDb.run(viewer, (tx) => this.owned(tx, viewer, id));
    return this.view(viewer, row);
  }

  /**
   * A stored match as it stands right now. Each piece is read again in its own store's public
   * scope: one that is no longer published, whose store is no longer approved, or that has sold
   * out is left out, and the price is today's. A look left with a single piece of several is no
   * longer a look.
   */
  private async live(
    tx: TenantTx,
    stored: StoredMatch,
  ): Promise<{ looks: MatchLook[]; singles: MatchPiece[] }> {
    const refs = [...stored.looks.flatMap((l) => l.pieces), ...stored.singles];
    const cards = await this.cards.read(tx, refs);
    const prices = new Map<string, number>();
    const tryOns = new Map<string, PublicTryOn>();
    const byStore = new Map<string, string[]>();
    for (const ref of refs) {
      if (!cards.has(ref.productId)) continue;
      byStore.set(ref.storeId, [...(byStore.get(ref.storeId) ?? []), ref.productId]);
    }
    for (const [storeId, productIds] of byStore) {
      await this.tenantDb.enterStore(tx, storeId);
      const variants = await tx.productVariant.findMany({
        where: { storeId, productId: { in: productIds }, priceMinor: { gt: 0 } },
        select: {
          productId: true,
          priceMinor: true,
          inventory: { select: { onHand: true, reserved: true } },
        },
      });
      for (const v of variants) {
        if ((v.inventory?.onHand ?? 0) - (v.inventory?.reserved ?? 0) <= 0) continue;
        const price = Number(v.priceMinor);
        prices.set(v.productId, Math.min(prices.get(v.productId) ?? price, price));
      }
      for (const [productId, image] of await this.tryOn.ready(tx, storeId, productIds)) {
        tryOns.set(productId, image);
      }
    }
    await this.tenantDb.enterStore(tx, '');

    const piece = (p: StoredPiece): MatchPiece[] => {
      const found = cards.get(p.productId);
      const priceMinor = prices.get(p.productId);
      if (!found || priceMinor === undefined) return [];
      return [
        {
          storeId: p.storeId,
          storeName: found.storeName,
          productId: p.productId,
          slots: p.slots,
          reasons: p.reasons,
          text: p.text,
          product: found.card,
          priceMinor,
          tryOn: tryOns.get(p.productId) ?? null,
        },
      ];
    };
    const looks = stored.looks.flatMap((look, index): MatchLook[] => {
      const pieces = look.pieces.flatMap(piece);
      if (pieces.length === 0 || (look.pieces.length > 1 && pieces.length < 2)) return [];
      return [
        {
          index,
          text: look.text,
          pieces,
          totalMinor: pieces.reduce((n, p) => n + p.priceMinor, 0),
        },
      ];
    });
    return { looks, singles: stored.singles.flatMap(piece) };
  }

  private async view(viewer: Viewer, row: OutfitRow): Promise<OutfitView> {
    const analysis = outfitAnalysisSchema.safeParse(row.analysis);
    const confirmed = outfitProfileSchema.safeParse(row.confirmed);
    const latest = row.matches[0];
    let match: OutfitMatch | null = null;
    if (latest) {
      const stored = storedMatchSchema.safeParse(latest.results);
      const shown =
        latest.status === 'READY' && stored.success
          ? await this.tenantDb.run(viewer, (tx) => this.live(tx, stored.data))
          : { looks: [], singles: [] };
      match = { status: latest.status, usedAi: latest.usedAi, ...shown };
    }
    return {
      id: row.id,
      status: row.status,
      retakeReason: isRetake(row.retakeReason) ? row.retakeReason : null,
      description: row.description,
      photoUrl: row.photoKey
        ? await this.storage.presignView('private', row.photoKey, 'image/webp', VIEW_SECONDS)
        : null,
      photoDeletesAt: row.photoKey && !row.keptAt ? row.expiresAt.toISOString() : null,
      analysis: analysis.success ? analysis.data : null,
      confirmed: confirmed.success ? confirmed.data : null,
      occasion: row.occasion,
      budgetMinor: row.budgetMinor === null ? null : Number(row.budgetMinor),
      slots: row.slots.filter(isSlot),
      match,
      createdAt: row.createdAt.toISOString(),
    };
  }

  // ---- Confirming ---------------------------------------------------------------------------------

  /** Records what the customer confirmed and queues the match. Matching never runs before this. */
  async confirm(viewer: Viewer, id: string, raw: ConfirmOutfit): Promise<OutfitView> {
    const input = confirmOutfitSchema.parse(raw);
    const row = await this.tenantDb.run(viewer, async (tx) => {
      const outfit = await this.owned(tx, viewer, id);
      if (outfit.status !== 'READY' && outfit.status !== 'MATCHED') {
        throw new AppException(
          'CONFLICT',
          409,
          'Not ready',
          outfit.status === 'MATCHING'
            ? 'A match is on its way. It usually takes under a minute.'
            : 'This outfit has not been read yet.',
        );
      }
      const runs = await tx.outfitMatch.count({ where: { outfitId: id } });
      if (runs >= MATCHES_PER_OUTFIT) {
        throw new AppException(
          'LIMIT_REACHED',
          409,
          'Limit reached',
          `One outfit can be matched ${String(MATCHES_PER_OUTFIT)} times. Start again with the photo to change more.`,
        );
      }
      const analysed = outfitAnalysisSchema.safeParse(outfit.analysis);
      const profile = confirmedProfile(input, analysed.success ? analysed.data.profile : null);
      const match = await tx.outfitMatch.create({ data: { outfitId: id }, select: { id: true } });
      await this.outbox.enqueue(tx, 'ai.outfit-match', {
        ...this.payload(this.ownerOf(viewer), id),
        matchId: match.id,
      });
      return tx.outfitAnalysis.update({
        where: { id },
        data: {
          status: 'MATCHING',
          confirmed: profile,
          confirmedAt: new Date(),
          occasion: input.occasion,
          budgetMinor: input.budgetMinor === null ? null : BigInt(input.budgetMinor),
          slots: input.slots,
          updatedAt: new Date(),
        },
        include: { matches: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });
    });
    return this.view(viewer, row);
  }

  // ---- Saving and deleting ------------------------------------------------------------------------

  /**
   * Saves one look of the match to the customer's account. Only pieces on sale and in stock right
   * now are saved. While the look exists, the outfit's photo is kept for it.
   */
  async saveLook(viewer: Viewer & { userId: string }, id: string, input: SaveOutfitLook) {
    return this.tenantDb.run(viewer, async (tx) => {
      const outfit = await this.owned(tx, viewer, id);
      const latest = outfit.matches[0];
      const stored = storedMatchSchema.safeParse(latest?.results);
      if (latest?.status !== 'READY' || !stored.success) throw notFound();
      const look = (await this.live(tx, stored.data)).looks.find((l) => l.index === input.look);
      if (!look) {
        throw new AppException(
          'CONFLICT',
          409,
          'Look no longer available',
          'Some of these pieces have sold out. Match the outfit again to see what is in stock.',
        );
      }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'looks:' + viewer.userId}))`;
      const count = await tx.savedLook.count({ where: { userId: viewer.userId } });
      if (count >= MAX_SAVED_LOOKS) {
        throw new AppException(
          'LIMIT_REACHED',
          409,
          'Limit reached',
          `You can keep up to ${String(MAX_SAVED_LOOKS)} looks.`,
        );
      }
      const saved = await tx.savedLook.create({
        data: { userId: viewer.userId, name: input.name, outfitId: id },
        select: { id: true },
      });
      await tx.savedLookItem.createMany({
        data: look.pieces.map((p, position) => ({
          lookId: saved.id,
          userId: viewer.userId,
          storeId: p.storeId,
          productId: p.productId,
          position,
        })),
      });
      await tx.outfitAnalysis.update({ where: { id }, data: { keptAt: new Date() } });
      return saved;
    });
  }

  /** Deletes the outfit and its photo at once. Saved looks stay, without the photo. */
  async remove(viewer: Viewer, id: string): Promise<void> {
    const key = await this.tenantDb.run(viewer, async (tx) => {
      const outfit = await this.owned(tx, viewer, id);
      await tx.outfitAnalysis.delete({ where: { id } });
      return outfit.photoKey;
    });
    await Promise.allSettled([
      this.storage.remove('private', key ?? outfitPhotoKey(id)),
      this.storage.remove('quarantine', outfitQuarantineKey(id)),
    ]);
  }
}
