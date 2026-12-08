import { Inject, Injectable } from '@nestjs/common';
import {
  ENQUIRIES_PER_HOUR,
  FEED_PAGE_SIZE,
  type MarketplaceFeed,
  type StoreType,
  PUBLIC_PAGE_SIZE,
  type Enquiry,
  type EnquiryInput,
  type EnquiryStatus,
  type PublicImage,
  type PublicProduct,
  type PublicProductList,
  type PublicStoreDetail,
  type TrustCriterion,
} from '@zewarhub/contracts';
import type { Redis } from 'ioredis';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AUTH_VALKEY } from '../../platform/auth/auth.tokens.js';
import { consumeRateLimit } from '../../platform/auth/rate-limit-storage.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { FieldCrypto } from '../../platform/crypto/field-crypto.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { MediaView } from '../media/media-view.js';
import { TryOnView } from '../try-on/try-on.service.js';
import { CAPTCHA, type CaptchaVerifier } from '../reports/captcha.js';
import { refreshTrust } from '../trust/trust-score.js';
import { DemandCounter } from './demand-counter.js';
import { ProductCards } from './product-cards.js';

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

/** Public page reads one address may make per minute: far above a person, well below a scraper. */
export const PUBLIC_READS_PER_MINUTE = 240;

/** Enquiries listed in the dashboard, newest first. */
const ENQUIRY_LIST = 100;

/** The store's own date today, so counts land on the day the store lives in. */
async function storeToday(tx: TenantTx, storeId: string): Promise<string> {
  const [row] = await tx.$queryRaw<{ today: string }[]>`
    SELECT to_char(now() AT TIME ZONE timezone, 'YYYY-MM-DD') AS today FROM stores WHERE id = ${storeId}::uuid`;
  return row?.today ?? new Date().toISOString().slice(0, 10);
}

/**
 * Public store and product pages (P1). Every read runs in the store's own scope, so a public
 * request can only ever see that one store, and only what is published: approved stores,
 * published products, processed media and the latest trust snapshot. Internal risk findings and
 * private documents never appear.
 */
@Injectable()
export class StorefrontService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly media: MediaView,
    private readonly cards: ProductCards,
    private readonly tryOn: TryOnView,
    private readonly demand: DemandCounter,
    private readonly outbox: OutboxService,
    private readonly crypto: FieldCrypto,
    @Inject(CAPTCHA) private readonly captcha: CaptchaVerifier,
    @Inject(AUTH_VALKEY) private readonly valkey: Redis,
    @InjectEnv() private readonly env: Env,
  ) {}

  /**
   * Public pages cost database reads and signed links, so each address gets a generous budget per
   * minute. The address is kept only as a keyed hash, for that minute.
   */
  async throttle(ip: string | undefined): Promise<void> {
    const source = this.crypto.blindIndex('REPORT_SOURCE', ip ?? 'unknown');
    const limit = await consumeRateLimit(this.valkey, `ratelimit:public:${source}`, {
      window: 60,
      max: PUBLIC_READS_PER_MINUTE,
    });
    if (!limit.allowed) {
      throw new AppException('RATE_LIMITED', 429, 'Too many requests', 'Try again in a minute.');
    }
  }

  async store(storeId: string): Promise<PublicStoreDetail> {
    return this.tenantDb.run({ storeId }, async (tx) => {
      const store = await tx.store.findUnique({
        where: { id: storeId },
        include: { application: true, policy: true },
      });
      if (!store || (store.status !== 'APPROVED' && store.status !== 'SUSPENDED')) throw notFound();
      const available = store.status === 'APPROVED';
      const base = {
        id: store.id,
        name: store.name,
        storeTypes: available
          ? store.application?.storeTypes.length
            ? store.application.storeTypes
            : [store.storeType]
          : [],
        city: available ? (store.application?.city ?? null) : null,
        available,
      };
      if (!available) return { ...base, trust: null, policies: null, productCount: 0 };
      const trust = await tx.trustSnapshot.findFirst({
        where: { storeId },
        orderBy: { createdAt: 'desc' },
      });
      const score = trust
        ? {
            score: trust.score,
            criteria: trust.criteria as unknown as TrustCriterion[],
            computedAt: trust.createdAt.toISOString(),
          }
        : await refreshTrust(tx, storeId).then((s) =>
            s ? { score: s.score, criteria: s.criteria, computedAt: s.computedAt } : null,
          );
      const p = store.policy;
      return {
        ...base,
        trust: score,
        policies: p
          ? {
              returnsEn: p.returnsEn,
              returnsUr: p.returnsUr,
              deliveryEn: p.deliveryEn,
              deliveryUr: p.deliveryUr,
            }
          : null,
        productCount: await tx.product.count({ where: { storeId, status: 'PUBLISHED' } }),
      };
    });
  }

  private async approved(tx: TenantTx, storeId: string): Promise<void> {
    const store = await tx.store.findUnique({ where: { id: storeId }, select: { status: true } });
    if (store?.status !== 'APPROVED') throw notFound();
  }

  /**
   * The buyer home page: the newest pieces from every approved store, a page at a time. A narrow
   * database function picks the IDs; each card is then read in its own store's scope.
   */
  async feed(cursor: string | undefined, type: StoreType | undefined): Promise<MarketplaceFeed> {
    return this.tenantDb.run({}, async (tx) => {
      const rows = await tx.$queryRaw<{ product_id: string; store_id: string }[]>`
        SELECT product_id, store_id
          FROM app_public_feed(${cursor ?? null}::uuid, ${FEED_PAGE_SIZE + 1}, ${type ?? null}::"StoreType")`;
      const page = rows.slice(0, FEED_PAGE_SIZE);
      const found = await this.cards.read(
        tx,
        page.map((r) => ({ storeId: r.store_id, productId: r.product_id })),
      );
      const items = page.flatMap((r) => {
        const hit = found.get(r.product_id);
        return hit ? [{ ...hit.card, storeId: r.store_id, storeName: hit.storeName }] : [];
      });
      return {
        items,
        nextCursor: rows.length > FEED_PAGE_SIZE ? (page.at(-1)?.product_id ?? null) : null,
      };
    });
  }

  /** Published products, newest first, a page at a time by keyset on the product ID. */
  async products(storeId: string, cursor: string | undefined): Promise<PublicProductList> {
    return this.tenantDb.run({ storeId }, async (tx) => {
      await this.approved(tx, storeId);
      const rows = await tx.product.findMany({
        where: { storeId, status: 'PUBLISHED', ...(cursor ? { id: { lt: cursor } } : {}) },
        orderBy: { id: 'desc' },
        take: PUBLIC_PAGE_SIZE + 1,
        select: {
          id: true,
          titleEn: true,
          titleUr: true,
          productType: true,
          variants: { select: { priceMinor: true, currency: true } },
          media: {
            where: { removedAt: null, status: 'READY', kind: 'IMAGE' },
            orderBy: { position: 'asc' },
            take: 1,
            include: { renditions: true },
          },
        },
      });
      const page = rows.slice(0, PUBLIC_PAGE_SIZE);
      const items = await Promise.all(
        page.map(async (p) => {
          const cover = p.media[0];
          let image: PublicImage | null = null;
          if (cover) {
            const urls = await this.media.urls(cover);
            const url = urls.medium ?? urls.large ?? urls.thumb;
            image = url
              ? {
                  url,
                  width: cover.width,
                  height: cover.height,
                  altEn: cover.altEn,
                  altUr: cover.altUr,
                }
              : null;
          }
          const prices = p.variants.map((v) => Number(v.priceMinor)).filter((n) => n > 0);
          return {
            id: p.id,
            titleEn: p.titleEn,
            titleUr: p.titleUr,
            productType: p.productType,
            fromPriceMinor: prices.length ? Math.min(...prices) : 0,
            currency: p.variants[0]?.currency ?? 'PKR',
            image,
          };
        }),
      );
      return {
        items,
        nextCursor: rows.length > PUBLIC_PAGE_SIZE ? (page.at(-1)?.id ?? null) : null,
      };
    });
  }

  async product(
    storeId: string,
    productId: string,
    visitor: { ip: string | undefined; agent: string | undefined },
  ): Promise<PublicProduct> {
    const result = await this.tenantDb.run({ storeId }, async (tx) => {
      await this.approved(tx, storeId);
      const p = await tx.product.findFirst({
        where: { id: productId, storeId, status: 'PUBLISHED' },
        include: {
          store: { select: { name: true, currency: true } },
          category: true,
          jewellery: true,
          gemstones: { orderBy: { position: 'asc' } },
          artificial: true,
          artifact: true,
          variants: { orderBy: { position: 'asc' }, include: { inventory: true } },
          media: {
            where: { removedAt: null, status: 'READY' },
            orderBy: { position: 'asc' },
            include: { renditions: true },
          },
        },
      });
      if (!p) throw notFound();
      const ids = p.variants.map((v) => v.id);
      const rules = new Set(
        (
          await tx.pricingRule.findMany({
            where: { storeId, enabled: true, variantId: { in: ids } },
            select: { variantId: true },
          })
        ).map((r) => r.variantId),
      );
      const rateDates = new Map(
        (
          await tx.$queryRaw<{ variant_id: string; rate_date: string | null }[]>`
            SELECT DISTINCT ON (variant_id) variant_id, inputs->>'rateEffectiveAt' AS rate_date
              FROM price_calculations
             WHERE store_id = ${storeId}::uuid AND variant_id = ANY(${ids}::uuid[])
             ORDER BY variant_id, created_at DESC, id DESC`
        ).map((r) => [r.variant_id, r.rate_date]),
      );
      const verifications = await tx.productVerification.findMany({
        where: { storeId, productId, rejectedNote: null },
        orderBy: { createdAt: 'asc' },
      });
      const trust = await tx.trustSnapshot.findFirst({
        where: { storeId },
        orderBy: { createdAt: 'desc' },
      });
      const media = await Promise.all(
        p.media.map(async (m) => {
          const urls = await this.media.urls(m);
          return {
            id: m.id,
            kind: m.kind,
            url: (m.kind === 'VIDEO' ? urls.video : (urls.large ?? urls.medium)) ?? '',
            thumbUrl: m.kind === 'VIDEO' ? urls.poster : urls.thumb,
            width: m.width,
            height: m.height,
            altEn: m.altEn,
            altUr: m.altUr,
            aiDisclosure: m.aiDisclosure,
          };
        }),
      );
      const product: PublicProduct = {
        id: p.id,
        store: { id: storeId, name: p.store.name, trustScore: trust?.score ?? null },
        productType: p.productType,
        titleEn: p.titleEn,
        titleUr: p.titleUr,
        descriptionEn: p.descriptionEn,
        descriptionUr: p.descriptionUr,
        category: p.category ? { nameEn: p.category.nameEn, nameUr: p.category.nameUr } : null,
        tags: p.tags,
        details: {
          metal: p.jewellery?.metal ?? null,
          fineness: p.jewellery?.fineness ?? null,
          hallmark: p.jewellery?.hallmark ?? null,
          gemstones: p.gemstones.map((g) => ({
            kind: g.kind,
            count: g.count,
            carats: g.weightPoints === null ? null : g.weightPoints / 100,
          })),
          baseMaterial: p.artificial?.baseMaterial ?? null,
          plating: p.artificial?.plating ?? null,
          stones: p.artificial?.stones ?? null,
          material: p.artifact?.material ?? null,
          maker: p.artifact?.maker ?? null,
          technique: p.artifact?.technique ?? null,
          dimensionsMm: p.artifact
            ? [p.artifact.lengthMm, p.artifact.widthMm, p.artifact.heightMm]
            : null,
        },
        variants: p.variants.map((v) => ({
          id: v.id,
          label: v.label,
          size: v.size,
          priceMinor: Number(v.priceMinor),
          inStock: (v.inventory?.onHand ?? 0) - (v.inventory?.reserved ?? 0) > 0,
          netWeightMg: v.netWeightMg,
          grossWeightMg: v.grossWeightMg,
          ratePriced: rules.has(v.id),
          rateDate: rules.has(v.id) ? (rateDates.get(v.id) ?? null) : null,
        })),
        media: media.filter((m) => m.url),
        tryOn: (await this.tryOn.ready(tx, storeId, [p.id])).get(p.id) ?? null,
        verifications: verifications.map((v) => ({
          kind: v.kind,
          issuer: v.issuer,
          number: v.number,
          issuedOn: v.issuedOn ? v.issuedOn.toISOString().slice(0, 10) : null,
          level: v.level,
        })),
        currency: p.store.currency,
      };
      return { product, today: await storeToday(tx, storeId) };
    });
    // Counted after the page is known to exist, outside the transaction.
    await this.demand.view(storeId, productId, result.today, visitor.ip, visitor.agent);
    return result.product;
  }

  /**
   * A customer's question. Limited per address, behind the CAPTCHA, written for the store, and
   * announced to its owners and managers by email without the customer's details.
   */
  async enquire(
    storeId: string,
    productId: string,
    input: EnquiryInput,
    ip: string | undefined,
  ): Promise<void> {
    const source = this.crypto.blindIndex('REPORT_SOURCE', ip ?? 'unknown');
    const limit = await consumeRateLimit(this.valkey, `ratelimit:enquiry:${source}`, {
      window: 60 * 60,
      max: ENQUIRIES_PER_HOUR,
    });
    if (!limit.allowed)
      throw new AppException('RATE_LIMITED', 429, 'Too many enquiries', 'Try again later.');
    if (!(await this.captcha.verify(input.captcha, ip))) {
      throw new AppException(
        'CAPTCHA_FAILED',
        400,
        'Check failed',
        'Complete the check and try again.',
      );
    }
    const today = await this.tenantDb.run({ storeId }, async (tx) => {
      await this.approved(tx, storeId);
      const product = await tx.product.findFirst({
        where: { id: productId, storeId, status: 'PUBLISHED' },
        select: { titleEn: true, titleUr: true, variants: { select: { id: true } } },
      });
      if (!product) throw notFound();
      if (input.variantId && !product.variants.some((v) => v.id === input.variantId)) {
        throw new AppException('VALIDATION_FAILED', 400, 'Validation failed', undefined, [
          { path: 'variantId', message: 'Not a variant of this product' },
        ]);
      }
      // The sender cannot read the enquiry back, so the row is written without returning it.
      await tx.enquiry.createMany({
        data: {
          storeId,
          productId,
          variantId: input.variantId ?? null,
          name: input.name,
          email: input.email ?? null,
          phone: input.phone ?? null,
          message: input.message,
          sourceHash: source,
        },
      });
      const store = await tx.store.findUniqueOrThrow({
        where: { id: storeId },
        select: {
          name: true,
          memberships: {
            where: { role: { in: ['OWNER', 'MANAGER'] } },
            select: { user: { select: { name: true, email: true, locale: true } } },
          },
        },
      });
      for (const { user } of store.memberships) {
        const locale = user.locale === 'ur' ? 'ur' : 'en';
        await this.outbox.enqueue(tx, 'store.enquiry', {
          to: user.email,
          name: user.name,
          locale,
          storeName: store.name,
          productTitle: locale === 'ur' && product.titleUr ? product.titleUr : product.titleEn,
          url: `${this.env.WEB_ORIGIN}/${locale}/seller/stores/${storeId}/enquiries`,
        });
      }
      return storeToday(tx, storeId);
    });
    await this.demand.enquiry(storeId, productId, today);
  }

  // ---- The store's side ----

  async enquiries(principal: Principal, access: StoreAccess): Promise<Enquiry[]> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const rows = await tx.enquiry.findMany({
        where: { storeId },
        orderBy: { createdAt: 'desc' },
        take: ENQUIRY_LIST,
      });
      const titles = new Map(
        (
          await tx.product.findMany({
            where: { storeId, id: { in: rows.map((r) => r.productId) } },
            select: { id: true, titleEn: true },
          })
        ).map((p) => [p.id, p.titleEn]),
      );
      const variantIds = rows.flatMap((r) => (r.variantId ? [r.variantId] : []));
      const labels = new Map(
        (
          await tx.productVariant.findMany({
            where: { storeId, id: { in: variantIds } },
            select: { id: true, label: true, sku: true },
          })
        ).map((v) => [v.id, [v.label, v.sku].filter(Boolean).join(' · ') || null]),
      );
      return rows.map((r) => ({
        id: r.id,
        productId: r.productId,
        productTitle: titles.get(r.productId) ?? '',
        variantLabel: r.variantId ? (labels.get(r.variantId) ?? null) : null,
        name: r.name,
        email: r.email,
        phone: r.phone,
        message: r.message,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async markEnquiry(
    principal: Principal,
    access: StoreAccess,
    id: string,
    status: EnquiryStatus,
  ): Promise<void> {
    const updated = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) =>
        tx.enquiry.updateMany({
          where: { id, storeId: access.storeId },
          data:
            status === 'HANDLED'
              ? { status, handledAt: new Date(), handledBy: principal.userId }
              : { status, handledAt: null, handledBy: null },
        }),
    );
    if (updated.count === 0) throw notFound();
  }
}
