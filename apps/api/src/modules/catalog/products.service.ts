import { Injectable } from '@nestjs/common';
import {
  allowedActions,
  EDITABLE_PRODUCT_STATUSES,
  listingWarnings,
  PRODUCT_TRANSITIONS,
  publishChecks,
  type CreateProduct,
  type FieldError,
  type MediaItem,
  type Product,
  type ProductAction,
  type ProductListQuery,
  type ProductPage,
  type StoreStatus,
  type StoreType,
  type UpdateProduct,
  type VariantInput,
} from '@zewarhub/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { LIVE_MEDIA, MediaView } from '../media/media-view.js';
import { queueStyleProfile } from '../style/style-profile.service.js';
import { quoteContext, requote } from '../trust/pricing.js';

const PAGE_SIZE = 30;

export const PRODUCT_INCLUDE = {
  variants: {
    orderBy: { position: 'asc' },
    include: { inventory: true, _count: { select: { movements: true } } },
  },
  jewellery: true,
  gemstones: { orderBy: { position: 'asc' } },
  artificial: true,
  artifact: true,
  collections: { select: { collectionId: true } },
  media: LIVE_MEDIA,
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof PRODUCT_INCLUDE }>;

/** A new ID before inserting, so the row can be written without reading it back first. */
export async function newId(tx: TenantTx): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT uuidv7()::text AS id`;
  const id = rows[0]?.id;
  if (!id) throw new Error('Could not allocate an ID');
  return id;
}

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

const staleVersion = () =>
  new AppException(
    'CONFLICT',
    409,
    'Product changed',
    'This product was changed somewhere else. Reload to see the latest version.',
  );

const invalid = (errors: FieldError[]) =>
  new AppException('VALIDATION_FAILED', 400, 'Invalid product', undefined, errors);

/** The store types a product may take: those the store applied with, or its original type. */
export async function storeTypesOf(tx: TenantTx, storeId: string) {
  const store = await tx.store.findUniqueOrThrow({
    where: { id: storeId },
    select: { status: true, storeType: true, application: { select: { storeTypes: true } } },
  });
  const applied = store.application?.storeTypes ?? [];
  return {
    status: store.status,
    types: (applied.length > 0 ? applied : [store.storeType]) as StoreType[],
  };
}

export function stockOf(
  level: { onHand: number; reserved: number; lowThreshold: number | null } | null,
) {
  const onHand = level?.onHand ?? 0;
  const lowThreshold = level?.lowThreshold ?? null;
  return {
    onHand,
    reserved: level?.reserved ?? 0,
    lowThreshold,
    low: lowThreshold !== null && onHand <= lowThreshold,
  };
}

export function productView(
  row: ProductRow,
  storeStatus: StoreStatus,
  media: MediaItem[],
): Product {
  const jewellery = {
    metal: row.jewellery?.metal ?? null,
    fineness: row.jewellery?.fineness ?? null,
    hallmark: row.jewellery?.hallmark ?? null,
  };
  const artificial = {
    baseMaterial: row.artificial?.baseMaterial ?? null,
    plating: row.artificial?.plating ?? null,
    stones: row.artificial?.stones ?? null,
  };
  const artifact = {
    material: row.artifact?.material ?? null,
    lengthMm: row.artifact?.lengthMm ?? null,
    widthMm: row.artifact?.widthMm ?? null,
    heightMm: row.artifact?.heightMm ?? null,
    maker: row.artifact?.maker ?? null,
    technique: row.artifact?.technique ?? null,
  };
  const variants = row.variants.map((v) => ({
    id: v.id,
    label: v.label,
    sku: v.sku,
    priceMinor: Number(v.priceMinor),
    currency: v.currency,
    size: v.size,
    grossWeightMg: v.grossWeightMg,
    netWeightMg: v.netWeightMg,
    stock: stockOf(v.inventory),
    hasHistory: v._count.movements > 0,
  }));
  const status = row.status;
  return {
    id: row.id,
    storeId: row.storeId,
    productType: row.productType,
    status,
    version: row.version,
    titleEn: row.titleEn,
    titleUr: row.titleUr,
    descriptionEn: row.descriptionEn,
    descriptionUr: row.descriptionUr,
    categoryId: row.categoryId,
    tags: row.tags,
    collectionIds: row.collections.map((c) => c.collectionId),
    jewellery,
    gemstones: row.gemstones.map((g) => ({
      kind: g.kind,
      count: g.count,
      weightPoints: g.weightPoints,
    })),
    artificial,
    artifact,
    variants,
    media,
    checks: publishChecks(
      {
        productType: row.productType,
        titleEn: row.titleEn,
        descriptionEn: row.descriptionEn,
        categoryId: row.categoryId,
        jewellery,
        artificial,
        artifact,
        variants,
        media: row.media.map((m) => ({
          kind: m.kind,
          status: m.status,
          aiDisclosure: m.aiDisclosure,
        })),
      },
      storeStatus,
    ),
    warnings: listingWarnings({
      productType: row.productType,
      plating: artificial.plating,
      texts: [
        row.titleEn,
        row.titleUr,
        row.descriptionEn,
        row.descriptionUr,
        artificial.stones,
        ...row.tags,
        ...variants.map((v) => v.label),
      ],
    }),
    actions: allowedActions(status),
    updatedAt: row.updatedAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

/** A check-violation raised by the lifecycle trigger, which backs up the checks in this service. */
function isCheckViolation(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message;
  return /only an approved store can publish|product status cannot change/.test(message);
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly mediaView: MediaView,
    private readonly storage: StorageService,
    private readonly outbox: OutboxService,
  ) {}

  /** The product as the editor sees it, with fresh media links. */
  async view(row: ProductRow, storeStatus: StoreStatus): Promise<Product> {
    return productView(row, storeStatus, await this.mediaView.items(row.media));
  }

  async list(
    principal: Principal,
    access: StoreAccess,
    query: ProductListQuery,
  ): Promise<ProductPage> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const search = query.q
        ? {
            OR: [
              { titleEn: { contains: query.q, mode: 'insensitive' as const } },
              { titleUr: { contains: query.q } },
              { variants: { some: { sku: { contains: query.q.toUpperCase() } } } },
            ],
          }
        : {};
      const rows = await tx.product.findMany({
        where: {
          storeId,
          ...(query.status ? { status: query.status } : {}),
          ...(query.cursor ? { id: { lt: query.cursor } } : {}),
          ...search,
        },
        orderBy: { id: 'desc' },
        take: PAGE_SIZE + 1,
        include: {
          variants: { include: { inventory: true } },
          media: {
            where: { removedAt: null, kind: 'IMAGE', status: 'READY' },
            orderBy: { position: 'asc' },
            take: 1,
            include: { renditions: { where: { name: 'thumb' } } },
          },
        },
      });
      const grouped = await tx.product.groupBy({
        by: ['status'],
        where: { storeId, ...search },
        _count: { _all: true },
      });
      const counts = { DRAFT: 0, PUBLISHED: 0, UNPUBLISHED: 0, ARCHIVED: 0 };
      for (const g of grouped) counts[g.status] = g._count._all;

      const page = rows.slice(0, PAGE_SIZE);
      const covers = await Promise.all(page.map((row) => this.mediaView.cover(row.media)));
      return {
        items: page.map((row, index) => {
          const prices = row.variants.map((v) => Number(v.priceMinor));
          const stocks = row.variants.map((v) => stockOf(v.inventory));
          return {
            id: row.id,
            productType: row.productType,
            status: row.status,
            titleEn: row.titleEn,
            titleUr: row.titleUr,
            categoryId: row.categoryId,
            variantCount: row.variants.length,
            priceMinMinor: prices.length > 0 ? Math.min(...prices) : 0,
            priceMaxMinor: prices.length > 0 ? Math.max(...prices) : 0,
            onHand: stocks.reduce((sum, s) => sum + s.onHand, 0),
            lowStock: stocks.some((s) => s.low),
            coverUrl: covers[index] ?? null,
            updatedAt: row.updatedAt.toISOString(),
          };
        }),
        nextCursor: rows.length > PAGE_SIZE ? (page.at(-1)?.id ?? null) : null,
        counts,
      };
    });
  }

  /** The product types this store may list: those it applied with. */
  async types(principal: Principal, access: StoreAccess): Promise<StoreType[]> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      return (await storeTypesOf(tx, storeId)).types;
    });
  }

  async get(principal: Principal, access: StoreAccess, productId: string): Promise<Product> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const { status } = await storeTypesOf(tx, storeId);
      return this.view(await this.load(tx, storeId, productId), status);
    });
  }

  async create(principal: Principal, access: StoreAccess, input: CreateProduct): Promise<Product> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const store = await storeTypesOf(tx, storeId);
      if (!store.types.includes(input.productType)) {
        throw invalid([
          { path: 'productType', message: 'This store does not sell this type of product' },
        ]);
      }
      const id = await newId(tx);
      const variantId = await newId(tx);
      await tx.product.create({
        data: {
          id,
          storeId,
          productType: input.productType,
          titleEn: input.titleEn,
          createdBy: principal.userId,
          updatedBy: principal.userId,
        },
      });
      await tx.productVariant.create({
        data: { id: variantId, productId: id, storeId, position: 0 },
      });
      await tx.inventoryLevel.create({ data: { variantId, storeId } });
      await this.audit.record(
        {
          action: 'catalog.product.create',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, productId: id, productType: input.productType },
        },
        tx,
      );
      return this.view(await this.load(tx, storeId, id), store.status);
    });
  }

  async update(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    input: UpdateProduct,
  ): Promise<Product> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const store = await storeTypesOf(tx, storeId);
      const current = await this.load(tx, storeId, productId);
      if (!EDITABLE_PRODUCT_STATUSES.includes(current.status)) {
        throw new AppException(
          'CONFLICT',
          409,
          'Product archived',
          'Restore this product before changing it.',
        );
      }
      if (current.version !== input.version) throw staleVersion();
      const type = current.productType;
      const changed: string[] = [];

      const data: Prisma.ProductUncheckedUpdateManyInput = {};
      for (const key of ['titleEn', 'titleUr', 'descriptionEn', 'descriptionUr', 'tags'] as const) {
        if (input[key] !== undefined) {
          (data as Record<string, unknown>)[key] = input[key];
          changed.push(key);
        }
      }
      if (input.categoryId !== undefined) {
        if (input.categoryId !== null) {
          const category = await tx.category.findUnique({ where: { id: input.categoryId } });
          if (!category || !category.productTypes.includes(type)) {
            throw invalid([{ path: 'categoryId', message: 'Choose a category for this type' }]);
          }
        }
        data.categoryId = input.categoryId;
        changed.push('categoryId');
      }

      const saved = await tx.product.updateMany({
        where: { id: productId, storeId, version: input.version },
        data: { ...data, version: input.version + 1, updatedBy: principal.userId },
      });
      if (saved.count !== 1) throw staleVersion();

      if (input.collectionIds !== undefined) {
        const ids = [...new Set(input.collectionIds)];
        const found = await tx.collection.count({ where: { id: { in: ids }, storeId } });
        if (found !== ids.length) {
          throw invalid([{ path: 'collectionIds', message: 'Unknown collection' }]);
        }
        await tx.collectionProduct.deleteMany({ where: { productId, storeId } });
        if (ids.length > 0) {
          await tx.collectionProduct.createMany({
            data: ids.map((collectionId) => ({ collectionId, productId, storeId })),
          });
        }
        changed.push('collectionIds');
      }

      await this.saveDetails(tx, storeId, productId, type, input, changed);
      if (input.variants !== undefined) {
        await this.saveVariants(tx, storeId, productId, current, input.variants);
        changed.push('variants');
      }
      // Prices that follow the metal rate are the server's to set: a weight, metal or purity edit
      // recalculates them here, in the same transaction.
      await requote(tx, storeId, { productId }, await quoteContext(tx));

      const row = await this.load(tx, storeId, productId);
      const view = await this.view(row, store.status);
      // A live product must stay complete. Unpublish first to make bigger changes.
      if (view.status === 'PUBLISHED') {
        const failing = view.checks.filter((c) => !c.ok && c.key !== 'STORE_APPROVED');
        if (failing.length > 0)
          throw publishBlocked(
            failing.map((c) => c.key),
            true,
          );
      }
      // A live piece's look may have changed: its style profile is drafted again if so.
      if (view.status === 'PUBLISHED') {
        await queueStyleProfile(this.outbox, tx, storeId, productId);
      }
      await this.audit.record(
        {
          action: 'catalog.product.update',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, productId, fields: changed.join(',') },
        },
        tx,
      );
      return view;
    });
  }

  async act(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    action: ProductAction,
    version: number,
  ): Promise<Product> {
    const { storeId } = access;
    try {
      return await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
        const store = await storeTypesOf(tx, storeId);
        const current = await this.load(tx, storeId, productId);
        if (current.version !== version) throw staleVersion();
        const from = current.status;
        const transition = PRODUCT_TRANSITIONS[action];
        if (!transition.from.includes(from)) {
          throw new AppException(
            'CONFLICT',
            409,
            'Not allowed now',
            `A ${from.toLowerCase()} product cannot be changed this way.`,
          );
        }
        if (action === 'publish') {
          const failing = productView(current, store.status, []).checks.filter((c) => !c.ok);
          if (failing.length > 0)
            throw publishBlocked(
              failing.map((c) => c.key),
              false,
            );
        }
        const saved = await tx.product.updateMany({
          where: { id: productId, storeId, version },
          data: {
            status: transition.to,
            version: version + 1,
            updatedBy: principal.userId,
            ...(action === 'publish' ? { publishedAt: new Date() } : {}),
          },
        });
        if (saved.count !== 1) throw staleVersion();
        if (action === 'publish') await queueStyleProfile(this.outbox, tx, storeId, productId);
        await this.audit.record(
          {
            action: `catalog.product.${action}`,
            outcome: 'success',
            actorUserId: principal.userId,
            metadata: { storeId, productId, from, to: transition.to },
          },
          tx,
        );
        return this.view(await this.load(tx, storeId, productId), store.status);
      });
    } catch (error) {
      // The trigger refused it: the store stopped being approved between the check and the write.
      if (isCheckViolation(error)) throw publishBlocked(['STORE_APPROVED'], false);
      throw error;
    }
  }

  async remove(principal: Principal, access: StoreAccess, productId: string): Promise<void> {
    const { storeId } = access;
    const keys = await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const current = await this.load(tx, storeId, productId);
      if (current.status !== 'DRAFT' || current.variants.some((v) => v._count.movements > 0)) {
        throw new AppException(
          'CONFLICT',
          409,
          'Cannot delete',
          'Only drafts without stock history can be deleted. Archive this product instead.',
        );
      }
      const renditions = await tx.mediaRendition.findMany({
        where: { storeId, media: { productId } },
        select: { storageKey: true },
      });
      await tx.product.deleteMany({ where: { id: productId, storeId } });
      await this.audit.record(
        {
          action: 'catalog.product.delete',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, productId },
        },
        tx,
      );
      return renditions.map((r) => r.storageKey);
    });
    // After the commit: a failed delete leaves an unreachable file, never a broken product.
    await Promise.allSettled(keys.map((key) => this.storage.remove('private', key)));
  }

  async load(tx: TenantTx, storeId: string, productId: string): Promise<ProductRow> {
    const row = await tx.product.findFirst({
      where: { id: productId, storeId },
      include: PRODUCT_INCLUDE,
    });
    if (!row) throw notFound();
    return row;
  }

  /** Only the details that belong to the product's type are accepted. */
  private async saveDetails(
    tx: TenantTx,
    storeId: string,
    productId: string,
    type: StoreType,
    input: UpdateProduct,
    changed: string[],
  ) {
    const wrongType: FieldError[] = [];
    if (input.jewellery !== undefined && type !== 'FINE_JEWELLERY') {
      wrongType.push({ path: 'jewellery', message: 'Only fine jewellery has metal and purity' });
    }
    if (input.gemstones !== undefined && type !== 'FINE_JEWELLERY') {
      wrongType.push({ path: 'gemstones', message: 'Only fine jewellery lists gemstones' });
    }
    if (input.artificial !== undefined && type !== 'ARTIFICIAL_JEWELLERY') {
      wrongType.push({ path: 'artificial', message: 'Not artificial jewellery' });
    }
    if (input.artifact !== undefined && type !== 'HANDMADE_ART') {
      wrongType.push({ path: 'artifact', message: 'Not handmade art' });
    }
    if (wrongType.length > 0) throw invalid(wrongType);

    if (input.jewellery !== undefined) {
      await tx.productJewelleryDetails.upsert({
        where: { productId },
        create: { productId, storeId, ...input.jewellery },
        update: input.jewellery,
      });
      changed.push('jewellery');
    }
    if (input.gemstones !== undefined) {
      await tx.productGemstone.deleteMany({ where: { productId, storeId } });
      if (input.gemstones.length > 0) {
        await tx.productGemstone.createMany({
          data: input.gemstones.map((g, position) => ({ ...g, productId, storeId, position })),
        });
      }
      changed.push('gemstones');
    }
    if (input.artificial !== undefined) {
      await tx.productArtificialDetails.upsert({
        where: { productId },
        create: { productId, storeId, ...input.artificial },
        update: input.artificial,
      });
      changed.push('artificial');
    }
    if (input.artifact !== undefined) {
      await tx.productArtifactDetails.upsert({
        where: { productId },
        create: { productId, storeId, ...input.artifact },
        update: input.artifact,
      });
      changed.push('artifact');
    }
  }

  /**
   * The list replaces the product's variants: listed IDs are updated, new entries created, and
   * missing ones removed. A variant with stock history cannot be removed.
   */
  private async saveVariants(
    tx: TenantTx,
    storeId: string,
    productId: string,
    current: ProductRow,
    variants: VariantInput[],
  ) {
    const existing = new Map(current.variants.map((v) => [v.id, v]));
    // Variants priced from the metal rate keep the price the server worked out.
    const ruled = new Set(
      (
        await tx.pricingRule.findMany({
          where: { storeId, enabled: true, variantId: { in: [...existing.keys()] } },
          select: { variantId: true },
        })
      ).map((r) => r.variantId),
    );
    const errors: FieldError[] = [];
    const skus = new Map<string, number>();
    variants.forEach((v, index) => {
      if (v.id !== undefined && !existing.has(v.id)) {
        errors.push({ path: `variants.${String(index)}.id`, message: 'Unknown variant' });
      }
      if (v.sku !== null) {
        const first = skus.get(v.sku);
        if (first !== undefined) {
          errors.push({ path: `variants.${String(index)}.sku`, message: 'SKU used twice' });
        } else skus.set(v.sku, index);
      }
    });
    const kept = new Set(variants.flatMap((v) => (v.id ? [v.id] : [])));
    for (const [id, variant] of existing) {
      if (!kept.has(id) && variant._count.movements > 0) {
        errors.push({
          path: 'variants',
          message: `${variant.sku ?? 'A variant'} has stock history. Set its stock to zero instead.`,
        });
      }
    }
    if (errors.length > 0) throw invalid(errors);

    const removed = [...existing.keys()].filter((id) => !kept.has(id));
    if (removed.length > 0) {
      await tx.productVariant.deleteMany({ where: { id: { in: removed }, storeId } });
    }
    // Clear SKUs first, so two variants can swap SKUs without tripping the unique key.
    await tx.productVariant.updateMany({
      where: { productId, storeId, id: { in: [...kept] } },
      data: { sku: null },
    });
    try {
      for (const [position, v] of variants.entries()) {
        const kept = v.id !== undefined && ruled.has(v.id) ? existing.get(v.id) : undefined;
        const fields = {
          label: v.label,
          sku: v.sku,
          priceMinor: kept ? kept.priceMinor : BigInt(v.priceMinor),
          size: v.size,
          grossWeightMg: v.grossWeightMg,
          netWeightMg: v.netWeightMg,
          position,
        };
        if (v.id) {
          await tx.productVariant.updateMany({ where: { id: v.id, storeId }, data: fields });
        } else {
          const id = await newId(tx);
          await tx.productVariant.create({ data: { ...fields, id, productId, storeId } });
          await tx.inventoryLevel.create({ data: { variantId: id, storeId } });
        }
      }
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppException(
          'CONFLICT',
          409,
          'SKU in use',
          'Another product in this store already uses one of these SKUs.',
          variants.flatMap((v, index) =>
            v.sku ? [{ path: `variants.${String(index)}.sku`, message: 'SKU in use' }] : [],
          ),
        );
      }
      throw error;
    }
  }
}

function publishBlocked(keys: string[], live: boolean) {
  return new AppException(
    'PUBLISH_BLOCKED',
    422,
    live ? 'Live product incomplete' : 'Not ready to publish',
    live
      ? 'This product is published, so it must stay complete. Unpublish it to make this change.'
      : 'Complete the listed items before publishing.',
    keys.map((key) => ({ path: key, message: 'Not done' })),
  );
}
