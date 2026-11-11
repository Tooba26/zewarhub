import { Injectable } from '@nestjs/common';
import type {
  LowStockItem,
  LowThresholdInput,
  Stock,
  StockMovement,
  StockMovementInput,
} from '@zewarhub/contracts';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { newId, stockOf } from './products.service.js';

const HISTORY_SIZE = 50;

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

interface LockedLevel {
  on_hand: number;
  reserved: number;
  low_threshold: number | null;
  low_alerted: boolean;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly outbox: OutboxService,
    @InjectEnv() private readonly env: Env,
  ) {}

  /**
   * Adds a ledger entry and moves the level with it. The level row is locked first, so two people
   * recording stock at once both count. The database refuses a level change without its entry.
   */
  async move(
    principal: Principal,
    access: StoreAccess,
    variantId: string,
    input: StockMovementInput,
  ): Promise<{ stock: Stock; movement: StockMovement }> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const level = await this.lock(tx, storeId, variantId);
      const onHand = level.on_hand + input.delta;
      if (onHand < 0) {
        throw new AppException(
          'STOCK_INSUFFICIENT',
          409,
          'Not enough stock',
          `Only ${String(level.on_hand)} in stock.`,
          [{ path: 'delta', message: 'More than in stock' }],
        );
      }

      const id = await newId(tx);
      const movement = await tx.inventoryMovement.create({
        data: {
          id,
          variantId,
          storeId,
          delta: input.delta,
          reason: input.reason,
          note: input.note ?? null,
          onHandAfter: onHand,
          actorUserId: principal.userId,
        },
      });

      // One alert per dip: it fires when stock reaches the threshold, and re-arms once it recovers.
      const threshold = level.low_threshold;
      const isLow = threshold !== null && onHand <= threshold;
      const alertNow = isLow && !level.low_alerted;
      await tx.inventoryLevel.updateMany({
        where: { variantId, storeId },
        data: { onHand, lowAlerted: isLow },
      });
      if (alertNow) await this.alert(tx, storeId, variantId, onHand, threshold);

      return {
        stock: stockOf({ onHand, reserved: level.reserved, lowThreshold: threshold }),
        movement: {
          id: movement.id,
          variantId,
          delta: movement.delta,
          reason: movement.reason,
          note: movement.note,
          onHandAfter: movement.onHandAfter,
          actorName: await this.nameOf(tx, principal.userId),
          createdAt: movement.createdAt.toISOString(),
        },
      };
    });
  }

  /**
   * Setting a threshold is not a dip, so it sends nothing. If stock is already at or below it, the
   * dip counts as alerted, and the next alert comes after stock recovers and falls again.
   */
  async setThreshold(
    principal: Principal,
    access: StoreAccess,
    variantId: string,
    input: LowThresholdInput,
  ): Promise<Stock> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const level = await this.lock(tx, storeId, variantId);
      const low = input.lowThreshold !== null && level.on_hand <= input.lowThreshold;
      await tx.inventoryLevel.updateMany({
        where: { variantId, storeId },
        data: { lowThreshold: input.lowThreshold, lowAlerted: low },
      });
      return stockOf({
        onHand: level.on_hand,
        reserved: level.reserved,
        lowThreshold: input.lowThreshold,
      });
    });
  }

  async history(
    principal: Principal,
    access: StoreAccess,
    productId: string,
  ): Promise<StockMovement[]> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const product = await tx.product.findFirst({ where: { id: productId, storeId } });
      if (!product) throw notFound();
      const rows = await tx.inventoryMovement.findMany({
        where: { storeId, variant: { productId } },
        orderBy: { id: 'desc' },
        take: HISTORY_SIZE,
      });
      const users = await tx.user.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.actorUserId))] } },
        select: { id: true, name: true },
      });
      const names = new Map(users.map((u) => [u.id, u.name]));
      return rows.map((r) => ({
        id: r.id,
        variantId: r.variantId,
        delta: r.delta,
        reason: r.reason,
        note: r.note,
        onHandAfter: r.onHandAfter,
        actorName: names.get(r.actorUserId) ?? '',
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  /** Variants at or below their threshold, for the store overview. Archived products are left out. */
  async lowStock(principal: Principal, access: StoreAccess): Promise<LowStockItem[]> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          product_id: string;
          variant_id: string;
          title_en: string;
          title_ur: string | null;
          label: string | null;
          sku: string | null;
          on_hand: number;
          low_threshold: number;
        }[]
      >`
        SELECT p.id AS product_id, v.id AS variant_id, p.title_en, p.title_ur, v.label, v.sku,
               l.on_hand, l.low_threshold
        FROM inventory_levels l
        JOIN product_variants v ON v.id = l.variant_id AND v.store_id = l.store_id
        JOIN products p ON p.id = v.product_id AND p.store_id = v.store_id
        WHERE l.store_id = ${storeId}::uuid
          AND l.low_threshold IS NOT NULL AND l.on_hand <= l.low_threshold
          AND p.status <> 'ARCHIVED'
        ORDER BY l.on_hand ASC, p.title_en ASC
        LIMIT 50`;
      return rows.map((r) => ({
        productId: r.product_id,
        variantId: r.variant_id,
        titleEn: r.title_en,
        titleUr: r.title_ur,
        label: r.label,
        sku: r.sku,
        onHand: r.on_hand,
        lowThreshold: r.low_threshold,
      }));
    });
  }

  private async lock(tx: TenantTx, storeId: string, variantId: string): Promise<LockedLevel> {
    // Row-level security applies here too: another store's variant simply is not found.
    const rows = await tx.$queryRaw<LockedLevel[]>`
      SELECT on_hand, reserved, low_threshold, low_alerted FROM inventory_levels
      WHERE variant_id = ${variantId}::uuid AND store_id = ${storeId}::uuid
      FOR UPDATE`;
    const level = rows[0];
    if (!level) throw notFound();
    return level;
  }

  private async nameOf(tx: TenantTx, userId: string): Promise<string> {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { name: true } });
    return user?.name ?? '';
  }

  /** Emails owners and managers, each in their own language. */
  private async alert(
    tx: TenantTx,
    storeId: string,
    variantId: string,
    onHand: number,
    lowThreshold: number,
  ) {
    const variant = await tx.productVariant.findFirst({
      where: { id: variantId, storeId },
      select: {
        label: true,
        sku: true,
        product: { select: { id: true, titleEn: true, titleUr: true } },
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
    if (!variant) return;
    for (const { user } of store.memberships) {
      const locale = user.locale === 'ur' ? 'ur' : 'en';
      const title =
        locale === 'ur'
          ? (variant.product.titleUr ?? variant.product.titleEn)
          : variant.product.titleEn;
      await this.outbox.enqueue(tx, 'inventory.low-stock', {
        to: user.email,
        name: user.name,
        locale,
        storeName: store.name,
        productTitle: title,
        variant: [variant.label, variant.sku].filter(Boolean).join(' · '),
        onHand,
        lowThreshold,
        url: new URL(
          `/${locale}/seller/stores/${storeId}/products/${variant.product.id}`,
          this.env.WEB_ORIGIN,
        ).toString(),
      });
    }
  }
}
