import { Injectable } from '@nestjs/common';
import {
  MAX_CART_LINES,
  MAX_CART_QUANTITY,
  cartAddSchema,
  type Cart,
  type CartAdd,
  type CartLine,
  type CartStoreGroup,
} from '@zewarhub/contracts';
import type { Principal } from '../../platform/auth/access.decorators.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { ProductCards } from '../storefront/product-cards.js';

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

interface VariantFacts {
  productId: string;
  label: string | null;
  priceMinor: number;
  inStock: boolean;
}

/**
 * The customer's cart. It only holds what they picked: prices and stock are read fresh from each
 * store every time, and nothing is reserved. Checkout (M17) reserves stock and fixes the price.
 * Rows are visible to the customer alone; stores never see carts.
 */
@Injectable()
export class CartService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly cards: ProductCards,
  ) {}

  private run<T>(principal: Principal, work: (tx: TenantTx) => Promise<T>): Promise<T> {
    return this.tenantDb.run({ userId: principal.userId }, work);
  }

  /** Options of one store, read in that store's scope, then back to the customer's own. */
  private async variants(
    tx: TenantTx,
    storeId: string,
    variantIds: string[],
  ): Promise<Map<string, VariantFacts>> {
    await this.tenantDb.enterStore(tx, storeId);
    const rows = await tx.productVariant.findMany({
      where: { storeId, id: { in: variantIds } },
      select: {
        id: true,
        productId: true,
        label: true,
        size: true,
        priceMinor: true,
        inventory: { select: { onHand: true, reserved: true } },
      },
    });
    await this.tenantDb.enterStore(tx, '');
    return new Map(
      rows.map((v) => [
        v.id,
        {
          productId: v.productId,
          label: [v.label, v.size].filter(Boolean).join(' · ') || null,
          priceMinor: Number(v.priceMinor),
          inStock: (v.inventory?.onHand ?? 0) - (v.inventory?.reserved ?? 0) > 0,
        },
      ]),
    );
  }

  async cart(principal: Principal): Promise<Cart> {
    return this.run(principal, async (tx) => {
      const rows = await tx.cartItem.findMany({
        where: { userId: principal.userId },
        orderBy: { createdAt: 'asc' },
      });
      const found = await this.cards.read(tx, rows);
      const groups = new Map<string, CartStoreGroup>();
      const facts = new Map<string, VariantFacts>();
      for (const storeId of new Set(rows.map((r) => r.storeId))) {
        const ids = rows.filter((r) => r.storeId === storeId).map((r) => r.variantId);
        for (const [id, f] of await this.variants(tx, storeId, ids)) facts.set(id, f);
      }
      for (const row of rows) {
        const hit = found.get(row.productId);
        const f = facts.get(row.variantId);
        const onSale = hit !== undefined && f?.productId === row.productId;
        const line: CartLine = {
          storeId: row.storeId,
          productId: row.productId,
          variantId: row.variantId,
          quantity: row.quantity,
          product: onSale ? hit.card : null,
          variantLabel: f?.label ?? null,
          unitPriceMinor: f?.priceMinor ?? 0,
          inStock: f?.inStock ?? false,
          available: onSale && f.inStock && f.priceMinor > 0,
        };
        const group = groups.get(row.storeId) ?? {
          storeId: row.storeId,
          storeName: hit?.storeName ?? null,
          lines: [],
          subtotalMinor: 0,
        };
        group.lines.push(line);
        if (line.available) group.subtotalMinor += line.unitPriceMinor * line.quantity;
        group.storeName ??= hit?.storeName ?? null;
        groups.set(row.storeId, group);
      }
      const stores = [...groups.values()];
      return {
        stores,
        itemCount: rows.reduce((n, r) => n + r.quantity, 0),
        totalMinor: stores.reduce((n, g) => n + g.subtotalMinor, 0),
        currency: 'PKR',
      };
    });
  }

  /** Adds a piece that is on sale and in stock. Adding it again raises the quantity, up to 10. */
  async add(principal: Principal, raw: CartAdd): Promise<void> {
    const input = cartAddSchema.parse(raw);
    await this.run(principal, async (tx) => {
      const found = await this.cards.read(tx, [input]);
      const facts = (await this.variants(tx, input.storeId, [input.variantId])).get(
        input.variantId,
      );
      if (!found.has(input.productId) || facts?.productId !== input.productId) throw notFound();
      if (!facts.inStock) {
        throw new AppException(
          'STOCK_INSUFFICIENT',
          409,
          'Out of stock',
          'This piece is sold out.',
        );
      }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'cart:' + principal.userId}))`;
      const existing = await tx.cartItem.findUnique({
        where: { userId_variantId: { userId: principal.userId, variantId: input.variantId } },
        select: { id: true, quantity: true },
      });
      if (existing) {
        await tx.cartItem.update({
          where: { id: existing.id },
          data: { quantity: Math.min(MAX_CART_QUANTITY, existing.quantity + input.quantity) },
        });
        return;
      }
      const lines = await tx.cartItem.count({ where: { userId: principal.userId } });
      if (lines >= MAX_CART_LINES) {
        throw new AppException(
          'LIMIT_REACHED',
          409,
          'Limit reached',
          `A cart holds up to ${String(MAX_CART_LINES)} pieces.`,
        );
      }
      await tx.cartItem.create({
        data: {
          userId: principal.userId,
          storeId: input.storeId,
          productId: input.productId,
          variantId: input.variantId,
          quantity: input.quantity,
        },
      });
    });
  }

  async setQuantity(principal: Principal, variantId: string, quantity: number): Promise<void> {
    const updated = await this.run(principal, (tx) =>
      tx.cartItem.updateMany({
        where: { userId: principal.userId, variantId },
        data: { quantity },
      }),
    );
    if (updated.count === 0) throw notFound();
  }

  async remove(principal: Principal, variantId: string): Promise<void> {
    await this.run(principal, (tx) =>
      tx.cartItem.deleteMany({ where: { userId: principal.userId, variantId } }),
    );
  }
}
