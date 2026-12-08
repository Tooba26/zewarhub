import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  OUTFIT_PHOTO_MAX_BYTES,
  OUTFIT_PHOTO_TYPES,
  PIECE_SLOTS,
  SLOT_PIECES,
  measuredColourSchema,
  outfitProfileSchema,
  type OutfitAnalysePayload,
  type OutfitMatchPayload,
  type PieceSlot,
  type RetakeReason,
} from '@zewarhub/contracts';
import { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service.js';
import { APP_ENV } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import type { MalwareScanner } from '../../platform/scanning/scanner.js';
import { sniffMediaType } from '../../platform/scanning/sniff.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { costMicros } from '../ai/pricing.js';
import { AI_PROVIDER, type AiProvider } from '../ai/provider.js';
import { MALWARE_SCANNER } from '../documents/file-scan.processor.js';
import { pixelGrid } from '../style/colour.js';
import { ruleMatch, wantedSlots, type Candidate } from './matching.js';
import { outfitPhotoKey, outfitQuarantineKey, type OutfitOwner } from './outfit-keys.js';
import {
  OUTFIT_JSON_SCHEMA,
  OUTFIT_SYSTEM,
  PICK_CANDIDATES,
  PICK_JSON_SCHEMA,
  PICK_SYSTEM,
  acceptPick,
  outfitPrompt,
  pickPrompt,
} from './outfit-prompts.js';
import {
  buildAnalysis,
  describeOutfit,
  isEmptyProfile,
  measureOutfit,
  parseOutfitDraft,
  type OutfitDraft,
} from './outfit-rules.js';
import { prepareOutfitPhoto } from './photo-quality.js';

/** Candidates read for one match. */
export const CANDIDATE_LIMIT = 200;
/** Expired outfits handled per transaction by the clean-up. */
const SWEEP_BATCH = 100;

const measuredList = z.array(measuredColourSchema).catch([]);
const isSlot = (s: string): s is PieceSlot => (PIECE_SLOTS as readonly string[]).includes(s);

interface CandidateRow {
  product_id: string;
  store_id: string;
  piece_types: Candidate['pieceTypes'];
  metal_tone: Candidate['metalTone'];
  style_family: Candidate['styleFamily'];
  heaviness: Candidate['heaviness'];
  necklace_length: Candidate['necklaceLength'];
  earring_type: Candidate['earringType'];
  occasions: Candidate['occasions'];
  stone_colours: Candidate['stoneColours'];
  measured_colours: unknown;
  price_minor: bigint;
}

const scopeOf = (p: { userId: string | null; guestKey: string | null }): OutfitOwner => ({
  userId: p.userId ?? undefined,
  guestKey: p.guestKey ?? undefined,
});

/**
 * Outfit work on the AI queue: checking and reading a dress, matching jewellery to it, and deleting
 * photos when their time is up. Each job acts as the outfit's owner, so row-level security limits
 * it to that one outfit.
 */
@Injectable()
export class OutfitRunner {
  private readonly logger = new Logger(OutfitRunner.name);

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
    @Inject(MALWARE_SCANNER) private readonly scanner: MalwareScanner,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  // ---- Reading the dress --------------------------------------------------------------------------

  private async retake(payload: OutfitAnalysePayload, reason: RetakeReason): Promise<void> {
    const { outfitId } = payload;
    await this.tenantDb.run(scopeOf(payload), (tx) =>
      tx.outfitAnalysis.updateMany({
        where: { id: outfitId, status: 'ANALYSING' },
        data: {
          status: 'NEEDS_RETAKE',
          retakeReason: reason,
          photoKey: null,
          photoDeletedAt: new Date(),
          updatedAt: new Date(),
        },
      }),
    );
    // A photo that cannot be used is not kept.
    await Promise.allSettled([
      this.storage.remove('quarantine', outfitQuarantineKey(outfitId)),
      this.storage.remove('private', outfitPhotoKey(outfitId)),
    ]);
  }

  /**
   * The checked, re-encoded photo. The upload is read from quarantine once: size, malware, real
   * type and quality, in that order. A retry after that finds the photo already in private storage.
   */
  private async photo(
    payload: OutfitAnalysePayload,
    row: { photoKey: string | null; photoBytes: number | null },
  ): Promise<{ bytes: Uint8Array } | { retake: RetakeReason }> {
    const { outfitId } = payload;
    if (row.photoKey) {
      const kept = await this.storage.read('private', row.photoKey, OUTFIT_PHOTO_MAX_BYTES);
      if (kept !== 'TOO_LARGE' && kept.length > 0) return { bytes: kept };
    }
    const source = outfitQuarantineKey(outfitId);
    const content = await this.storage.read(
      'quarantine',
      source,
      Math.min(row.photoBytes ?? OUTFIT_PHOTO_MAX_BYTES, OUTFIT_PHOTO_MAX_BYTES),
    );
    if (content === 'TOO_LARGE' || content.length === 0) return { retake: 'UNREADABLE' };
    const verdict = await this.scanner.scan(content);
    if (!verdict.clean) {
      await this.audit.record({
        action: 'outfit.malware_detected',
        outcome: 'failure',
        actorUserId: payload.userId ?? undefined,
        metadata: { outfitId, signature: verdict.signature },
      });
      return { retake: 'UNREADABLE' };
    }
    const type = sniffMediaType(content);
    if (!type || !(OUTFIT_PHOTO_TYPES as readonly string[]).includes(type)) {
      return { retake: 'UNREADABLE' };
    }
    const prepared = await prepareOutfitPhoto(content);
    if (!prepared.ok) return { retake: prepared.reason };
    const key = outfitPhotoKey(outfitId);
    await this.storage.write('private', key, prepared.bytes, 'image/webp');
    const saved = await this.tenantDb.run(scopeOf(payload), (tx) =>
      tx.outfitAnalysis.updateMany({
        where: { id: outfitId, status: 'ANALYSING' },
        data: { photoKey: key },
      }),
    );
    await this.storage.remove('quarantine', source);
    if (saved.count === 0) {
      // Deleted by the customer in the meantime.
      await this.storage.remove('private', key);
      return { retake: 'UNREADABLE' };
    }
    return { bytes: prepared.bytes };
  }

  async analyse(payload: OutfitAnalysePayload, useAi = true): Promise<{ status: string }> {
    const { outfitId } = payload;
    const row = await this.tenantDb.run(scopeOf(payload), (tx) =>
      tx.outfitAnalysis.findFirst({ where: { id: outfitId } }),
    );
    if (!row || row.status !== 'ANALYSING') return { status: 'skipped' };

    let photo: Uint8Array | null = null;
    if (row.photoType) {
      const result = await this.photo(payload, row);
      if ('retake' in result) {
        await this.retake(payload, result.retake);
        return { status: `retake:${result.retake}` };
      }
      photo = result.bytes;
    }

    let draft: OutfitDraft | null = null;
    let model: string | null = null;
    let cost = 0;
    if (useAi && this.env.AI_PROVIDER !== 'none') {
      const result = await this.provider.structured({
        system: OUTFIT_SYSTEM,
        prompt: outfitPrompt(row.description, photo !== null),
        schema: OUTFIT_JSON_SCHEMA,
        images: photo ? [{ mediaType: 'image/webp', data: photo }] : [],
      });
      model = result.model;
      cost = costMicros(result.model, result.usage) ?? 0;
      draft = result.refused ? null : parseOutfitDraft(result.json);
    }
    if (photo && draft && !draft.hasGarment) {
      await this.retake(payload, 'NO_GARMENT');
      return { status: 'retake:NO_GARMENT' };
    }

    const analysis = buildAnalysis({
      draft: draft?.hasGarment ? draft : null,
      described: describeOutfit(row.description),
      measured: photo ? measureOutfit(await pixelGrid(photo), draft?.regions ?? null) : null,
      chosenOccasion: row.occasion,
    });
    const understood = !isEmptyProfile(analysis.profile);
    await this.tenantDb.run(scopeOf(payload), (tx) =>
      tx.outfitAnalysis.updateMany({
        where: { id: outfitId, status: 'ANALYSING' },
        data: {
          status: understood ? 'READY' : 'FAILED',
          analysis: analysis,
          model,
          costMicros: BigInt(cost),
          updatedAt: new Date(),
        },
      }),
    );
    return { status: understood ? 'ready' : 'failed' };
  }

  /** After the last attempt failed: nothing more will be tried, and the customer is told. */
  async failAnalysis(payload: OutfitAnalysePayload): Promise<void> {
    await this.tenantDb.run(scopeOf(payload), (tx) =>
      tx.outfitAnalysis.updateMany({
        where: { id: payload.outfitId, status: 'ANALYSING' },
        data: { status: 'FAILED', updatedAt: new Date() },
      }),
    );
  }

  // ---- Matching -----------------------------------------------------------------------------------

  async match(payload: OutfitMatchPayload, useAi = true): Promise<{ status: string }> {
    const { outfitId, matchId } = payload;
    const loaded = await this.tenantDb.run(scopeOf(payload), async (tx) => {
      const outfit = await tx.outfitAnalysis.findFirst({ where: { id: outfitId } });
      const match = await tx.outfitMatch.findFirst({ where: { id: matchId, outfitId } });
      if (!outfit || match?.status !== 'PENDING') return null;
      const profile = outfitProfileSchema.safeParse(outfit.confirmed);
      if (!profile.success) return null;
      const wanted = wantedSlots(profile.data, outfit.slots.filter(isSlot));
      const pieces = wanted.flatMap((slot) => [...SLOT_PIECES[slot]]);
      // In stock, published, in an approved store, within the budget: decided by the database.
      // Lists are read as text: the driver does not know the array types of these vocabularies.
      const rows = await tx.$queryRaw<CandidateRow[]>`
        SELECT product_id, store_id, piece_types::text[] AS piece_types, metal_tone::text,
               style_family::text, heaviness::text, necklace_length::text, earring_type::text,
               occasions::text[] AS occasions, stone_colours::text[] AS stone_colours,
               measured_colours, price_minor
          FROM app_outfit_candidates(${pieces}::"PieceType"[], ${outfit.budgetMinor}::bigint, ${CANDIDATE_LIMIT})`;
      return { outfit, profile: profile.data, wanted, rows };
    });
    if (!loaded) return { status: 'skipped' };
    const { outfit, profile, wanted, rows } = loaded;

    const candidates: Candidate[] = rows.map((r) => ({
      productId: r.product_id,
      storeId: r.store_id,
      pieceTypes: r.piece_types,
      metalTone: r.metal_tone,
      styleFamily: r.style_family,
      heaviness: r.heaviness,
      necklaceLength: r.necklace_length,
      earringType: r.earring_type,
      occasions: r.occasions,
      stoneColours: r.stone_colours,
      measuredColours: measuredList.parse(r.measured_colours),
      priceMinor: Number(r.price_minor),
    }));
    const asked = outfit.slots.filter(isSlot);
    const rules = ruleMatch(profile, candidates, asked);
    let results = rules.match;
    let usedAi = false;
    let model: string | null = null;
    let cost = 0;
    if (useAi && this.env.AI_PROVIDER !== 'none' && rules.ranked.length > 0) {
      const top = rules.ranked.slice(0, PICK_CANDIDATES);
      const locale = outfit.locale === 'ur' ? 'ur' : 'en';
      const result = await this.provider.structured({
        system: PICK_SYSTEM,
        prompt: pickPrompt(profile, top, wanted, locale),
        schema: PICK_JSON_SCHEMA,
      });
      model = result.model;
      cost = costMicros(result.model, result.usage) ?? 0;
      const accepted = result.refused
        ? null
        : acceptPick(result.json, top, wanted, rules.match, profile);
      if (accepted) {
        results = accepted;
        usedAi = true;
      } else {
        this.logger.warn({ outfitId, matchId }, 'Model pick not usable; rule-based match shown');
      }
    }

    await this.tenantDb.run(scopeOf(payload), async (tx) => {
      const saved = await tx.outfitMatch.updateMany({
        where: { id: matchId, status: 'PENDING' },
        data: {
          status: 'READY',
          results: results,
          usedAi,
          model,
          costMicros: BigInt(cost),
          completedAt: new Date(),
        },
      });
      if (saved.count === 1) {
        await tx.outfitAnalysis.updateMany({
          where: { id: outfitId, status: 'MATCHING' },
          data: { status: 'MATCHED', updatedAt: new Date() },
        });
      }
    });
    return { status: usedAi ? 'matched:ai' : 'matched:rules' };
  }

  async failMatch(payload: OutfitMatchPayload): Promise<void> {
    await this.tenantDb.run(scopeOf(payload), async (tx) => {
      const failed = await tx.outfitMatch.updateMany({
        where: { id: payload.matchId, status: 'PENDING' },
        data: { status: 'FAILED', completedAt: new Date() },
      });
      if (failed.count === 1) {
        // Back to the confirmed profile, so the customer can try again.
        await tx.outfitAnalysis.updateMany({
          where: { id: payload.outfitId, status: 'MATCHING' },
          data: { status: 'READY', updatedAt: new Date() },
        });
      }
    });
  }

  // ---- Clean-up -----------------------------------------------------------------------------------

  /**
   * Deletes outfit photos past their time. A photo kept by a saved look stays. Outfits made
   * without an account, and uploads that were never finished, go entirely. The clean-up can see
   * expired outfits only.
   */
  async sweep(): Promise<{ photos: number; outfits: number }> {
    const totals = { photos: 0, outfits: 0 };
    for (;;) {
      const batch = await this.tenantDb.system('outfit photo clean-up', (tx) =>
        tx.outfitAnalysis.findMany({
          where: {
            expiresAt: { lt: new Date() },
            OR: [
              { userId: null },
              { status: 'AWAITING_UPLOAD' },
              { photoKey: { not: null }, keptAt: null },
            ],
          },
          orderBy: { expiresAt: 'asc' },
          take: SWEEP_BATCH,
          select: { id: true, userId: true, status: true, photoKey: true },
        }),
      );
      if (batch.length === 0) return totals;
      for (const row of batch) {
        // Storage first: if it fails the row stays and the next run tries again.
        await this.storage.remove('quarantine', outfitQuarantineKey(row.id));
        await this.storage.remove('private', row.photoKey ?? outfitPhotoKey(row.id));
        if (row.photoKey) totals.photos += 1;
      }
      const gone = batch.filter((r) => r.userId === null || r.status === 'AWAITING_UPLOAD');
      const kept = batch.filter((r) => !gone.includes(r));
      await this.tenantDb.system('outfit photo clean-up', async (tx) => {
        await tx.outfitAnalysis.deleteMany({ where: { id: { in: gone.map((r) => r.id) } } });
        await tx.outfitAnalysis.updateMany({
          where: { id: { in: kept.map((r) => r.id) } },
          data: { photoKey: null, photoDeletedAt: new Date() },
        });
      });
      totals.outfits += gone.length;
      if (batch.length < SWEEP_BATCH) return totals;
    }
  }
}
