import { Injectable } from '@nestjs/common';
import {
  MAX_ADDRESSES,
  MAX_LOOK_ITEMS,
  MAX_SAVED_LOOKS,
  MAX_WISHLIST_ITEMS,
  addressInputSchema,
  savedLookInputSchema,
  type AddressInput,
  type CustomerAddress,
  type CustomerDataExport,
  type Me,
  type ProfileUpdate,
  type SavedLook,
  type SavedLookInput,
  type SavedProduct,
  type Wishlist,
  type WishlistAdd,
} from '@zewarhub/contracts';
import type { Principal } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { outfitPhotoKey, outfitQuarantineKey } from '../outfits/outfit-keys.js';
import { ProductCards, type FoundCard } from '../storefront/product-cards.js';

/** Account deletion needs a sign-in within this many minutes, matching Better Auth's `freshAge`. */
export const FRESH_SIGN_IN_MINUTES = 10;

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');
const limit = (what: string, max: number) =>
  new AppException(
    'LIMIT_REACHED',
    409,
    'Limit reached',
    `You can keep up to ${String(max)} ${what}.`,
  );

type AddressRow = {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  province: CustomerAddress['province'];
  postalCode: string | null;
  isDefault: boolean;
  createdAt: Date;
};

const toAddress = (a: AddressRow): CustomerAddress => ({
  id: a.id,
  label: a.label,
  recipientName: a.recipientName,
  phone: a.phone,
  line1: a.line1,
  line2: a.line2,
  city: a.city,
  province: a.province,
  postalCode: a.postalCode,
  isDefault: a.isDefault,
  createdAt: a.createdAt.toISOString(),
});

interface Ref {
  storeId: string;
  productId: string;
}

/**
 * A customer's own account: profile, addresses, wishlist, saved looks, data export and deletion.
 * Every query runs with only the customer's user ID set, so row-level security limits it to their
 * own rows. Product details come from each store's public scope, one store at a time, and only for
 * approved stores and published products, exactly as a visitor would see them.
 */
@Injectable()
export class AccountService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly productCards: ProductCards,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  private run<T>(principal: Principal, work: (tx: TenantTx) => Promise<T>): Promise<T> {
    return this.tenantDb.run({ userId: principal.userId }, work);
  }

  // ---- Profile ------------------------------------------------------------------------------------

  async me(principal: Principal): Promise<Me> {
    const memberships = await this.run(principal, (tx) =>
      tx.storeMembership.count({ where: { userId: principal.userId } }),
    );
    return {
      id: principal.userId,
      email: principal.email,
      name: principal.name,
      platformRole: principal.platformRole,
      twoFactorEnabled: principal.twoFactorEnabled,
      phoneNumber: principal.phoneNumber,
      phoneNumberVerified: principal.phoneNumberVerified,
      locale: principal.locale,
      hasStores: memberships > 0,
    };
  }

  async updateProfile(principal: Principal, input: ProfileUpdate): Promise<Me> {
    const user = await this.run(principal, (tx) =>
      tx.user.update({
        where: { id: principal.userId },
        data: {
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.locale === undefined ? {} : { locale: input.locale }),
        },
        select: { name: true, locale: true },
      }),
    );
    return this.me({ ...principal, name: user.name, locale: user.locale === 'ur' ? 'ur' : 'en' });
  }

  // ---- Addresses ----------------------------------------------------------------------------------

  async addresses(principal: Principal): Promise<CustomerAddress[]> {
    const rows = await this.run(principal, (tx) =>
      tx.customerAddress.findMany({
        where: { userId: principal.userId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      }),
    );
    return rows.map(toAddress);
  }

  async addAddress(principal: Principal, raw: AddressInput): Promise<CustomerAddress> {
    const input = addressInputSchema.parse(raw);
    const row = await this.run(principal, async (tx) => {
      // Serialises a customer's own address changes, so the limit and the single default hold.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'addresses:' + principal.userId}))`;
      const count = await tx.customerAddress.count({ where: { userId: principal.userId } });
      if (count >= MAX_ADDRESSES) throw limit('addresses', MAX_ADDRESSES);
      // The first address is the default whatever the customer chose.
      const isDefault = input.isDefault || count === 0;
      if (isDefault) await this.clearDefault(tx, principal.userId);
      return tx.customerAddress.create({
        data: { ...input, isDefault, userId: principal.userId },
      });
    });
    return toAddress(row);
  }

  async updateAddress(
    principal: Principal,
    addressId: string,
    raw: AddressInput,
  ): Promise<CustomerAddress> {
    const input = addressInputSchema.parse(raw);
    const row = await this.run(principal, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'addresses:' + principal.userId}))`;
      const current = await tx.customerAddress.findFirst({
        where: { id: addressId, userId: principal.userId },
        select: { isDefault: true },
      });
      if (!current) throw notFound();
      // The default moves only by choosing another; unticking it would leave none.
      const isDefault = input.isDefault || current.isDefault;
      if (isDefault && !current.isDefault) await this.clearDefault(tx, principal.userId);
      return tx.customerAddress.update({
        where: { id: addressId },
        data: { ...input, isDefault },
      });
    });
    return toAddress(row);
  }

  async removeAddress(principal: Principal, addressId: string): Promise<void> {
    await this.run(principal, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'addresses:' + principal.userId}))`;
      const removed = await tx.customerAddress.deleteMany({
        where: { id: addressId, userId: principal.userId },
      });
      if (removed.count === 0) throw notFound();
      // The oldest remaining address becomes the default, so there is always one when any exist.
      const hasDefault = await tx.customerAddress.count({
        where: { userId: principal.userId, isDefault: true },
      });
      if (hasDefault === 0) {
        const next = await tx.customerAddress.findFirst({
          where: { userId: principal.userId },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        });
        if (next)
          await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } });
      }
    });
  }

  private async clearDefault(tx: TenantTx, userId: string): Promise<void> {
    await tx.customerAddress.updateMany({
      where: { userId, isDefault: true },
      data: { isDefault: false },
    });
  }

  // ---- Products as a visitor sees them ------------------------------------------------------------

  private cards(tx: TenantTx, refs: Ref[]): Promise<Map<string, FoundCard>> {
    return this.productCards.read(tx, refs);
  }

  /** True when a visitor could see this product right now. */
  private async onSale(tx: TenantTx, ref: Ref): Promise<boolean> {
    const cards = await this.cards(tx, [ref]);
    return cards.has(ref.productId);
  }

  private saved(
    refs: (Ref & { createdAt: Date })[],
    cards: Map<string, FoundCard>,
  ): SavedProduct[] {
    return refs.map((r) => {
      const found = cards.get(r.productId);
      return {
        storeId: r.storeId,
        productId: r.productId,
        savedAt: r.createdAt.toISOString(),
        product: found?.card ?? null,
        storeName: found?.storeName ?? null,
      };
    });
  }

  // ---- Wishlist -----------------------------------------------------------------------------------

  async wishlist(principal: Principal): Promise<Wishlist> {
    return this.run(principal, async (tx) => {
      const rows = await tx.wishlistItem.findMany({
        where: { userId: principal.userId },
        orderBy: { createdAt: 'desc' },
        select: { storeId: true, productId: true, createdAt: true },
      });
      return { items: this.saved(rows, await this.cards(tx, rows)) };
    });
  }

  /** Saving the same product twice is harmless. Only products on sale can be saved. */
  async addToWishlist(principal: Principal, ref: WishlistAdd): Promise<void> {
    await this.run(principal, async (tx) => {
      if (!(await this.onSale(tx, ref))) throw notFound();
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'wishlist:' + principal.userId}))`;
      const exists = await tx.wishlistItem.findFirst({
        where: { userId: principal.userId, productId: ref.productId },
        select: { id: true },
      });
      if (exists) return;
      const count = await tx.wishlistItem.count({ where: { userId: principal.userId } });
      if (count >= MAX_WISHLIST_ITEMS) throw limit('saved pieces', MAX_WISHLIST_ITEMS);
      await tx.wishlistItem.create({
        data: { userId: principal.userId, storeId: ref.storeId, productId: ref.productId },
      });
    });
  }

  async removeFromWishlist(principal: Principal, productId: string): Promise<void> {
    await this.run(principal, (tx) =>
      tx.wishlistItem.deleteMany({ where: { userId: principal.userId, productId } }),
    );
  }

  // ---- Saved looks --------------------------------------------------------------------------------

  async looks(principal: Principal): Promise<SavedLook[]> {
    return this.run(principal, async (tx) => {
      const looks = await tx.savedLook.findMany({
        where: { userId: principal.userId },
        orderBy: { createdAt: 'desc' },
        include: { items: { orderBy: { position: 'asc' } } },
      });
      const cards = await this.cards(
        tx,
        looks.flatMap((l) => l.items),
      );
      return looks.map((l) => ({
        id: l.id,
        name: l.name,
        note: l.note,
        createdAt: l.createdAt.toISOString(),
        items: this.saved(l.items, cards),
      }));
    });
  }

  async createLook(principal: Principal, raw: SavedLookInput): Promise<{ id: string }> {
    const input = savedLookInputSchema.parse(raw);
    const unique = [...new Map(input.items.map((i) => [i.productId, i])).values()];
    if (unique.length > MAX_LOOK_ITEMS) throw limit('pieces in a look', MAX_LOOK_ITEMS);
    return this.run(principal, async (tx) => {
      const cards = await this.cards(tx, unique);
      if (unique.some((i) => !cards.has(i.productId))) throw notFound();
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'looks:' + principal.userId}))`;
      const count = await tx.savedLook.count({ where: { userId: principal.userId } });
      if (count >= MAX_SAVED_LOOKS) throw limit('looks', MAX_SAVED_LOOKS);
      const look = await tx.savedLook.create({
        data: { userId: principal.userId, name: input.name, note: input.note },
        select: { id: true },
      });
      if (unique.length) {
        await tx.savedLookItem.createMany({
          data: unique.map((item, position) => ({
            lookId: look.id,
            userId: principal.userId,
            storeId: item.storeId,
            productId: item.productId,
            position,
          })),
        });
      }
      return look;
    });
  }

  async removeLook(principal: Principal, lookId: string): Promise<void> {
    await this.run(principal, async (tx) => {
      const look = await tx.savedLook.findFirst({
        where: { id: lookId, userId: principal.userId },
        select: { outfitId: true },
      });
      if (!look) throw notFound();
      await tx.savedLook.delete({ where: { id: lookId } });
      // An outfit photo is kept only while a saved look uses it. With the last such look gone, it
      // is deleted at the next clean-up, or 24 hours after upload if that is still to come.
      if (look.outfitId) {
        const others = await tx.savedLook.count({ where: { outfitId: look.outfitId } });
        if (others === 0) {
          await tx.outfitAnalysis.updateMany({
            where: { id: look.outfitId },
            data: { keptAt: null },
          });
        }
      }
    });
  }

  // ---- Data export --------------------------------------------------------------------------------

  /**
   * Everything held about the customer, read in one transaction. Order history comes from the
   * buyer records on the audited platform path, filtered to this customer alone.
   */
  async exportData(principal: Principal, requestId?: string): Promise<CustomerDataExport> {
    const own = await this.run(principal, async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: principal.userId },
        select: {
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          phoneNumber: true,
          locale: true,
          twoFactorEnabled: true,
          createdAt: true,
          sessions: {
            orderBy: { createdAt: 'desc' },
            select: { createdAt: true, expiresAt: true, ipAddress: true, userAgent: true },
          },
        },
      });
      const [addresses, wishlist, looks, cart, outfits] = await Promise.all([
        tx.customerAddress.findMany({
          where: { userId: principal.userId },
          orderBy: { createdAt: 'asc' },
        }),
        tx.wishlistItem.findMany({
          where: { userId: principal.userId },
          orderBy: { createdAt: 'asc' },
        }),
        tx.savedLook.findMany({
          where: { userId: principal.userId },
          orderBy: { createdAt: 'asc' },
          include: { items: { orderBy: { position: 'asc' } } },
        }),
        tx.cartItem.findMany({
          where: { userId: principal.userId },
          orderBy: { createdAt: 'asc' },
        }),
        tx.outfitAnalysis.findMany({
          where: { userId: principal.userId },
          orderBy: { createdAt: 'asc' },
        }),
      ]);
      return { user, addresses, wishlist, looks, cart, outfits };
    });

    const orders = await this.tenantDb.platform(
      { userId: principal.userId, reason: 'customer data export (own orders)', requestId },
      (tx) =>
        tx.order.findMany({
          where: { customer: { userId: principal.userId } },
          orderBy: { placedAt: 'asc' },
          select: { id: true, placedAt: true, totalMinor: true, currency: true },
        }),
    );

    await this.audit.record({
      action: 'account.data_exported',
      outcome: 'success',
      actorUserId: principal.userId,
      requestId,
    });

    const { user } = own;
    return {
      exportedAt: new Date().toISOString(),
      format: 'zewarhub.customer-export.v1',
      account: {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        phoneNumber: user.phoneNumber,
        locale: user.locale,
        twoFactorEnabled: user.twoFactorEnabled,
        createdAt: user.createdAt.toISOString(),
      },
      signIns: user.sessions.map((s) => ({
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
      })),
      addresses: own.addresses.map(toAddress),
      wishlist: own.wishlist.map((w) => ({
        storeId: w.storeId,
        productId: w.productId,
        savedAt: w.createdAt.toISOString(),
      })),
      savedLooks: own.looks.map((l) => ({
        id: l.id,
        name: l.name,
        note: l.note,
        createdAt: l.createdAt.toISOString(),
        items: l.items.map((i) => ({ storeId: i.storeId, productId: i.productId })),
      })),
      cart: own.cart.map((c) => ({
        storeId: c.storeId,
        productId: c.productId,
        variantId: c.variantId,
        quantity: c.quantity,
      })),
      outfits: own.outfits.map((o) => ({
        id: o.id,
        createdAt: o.createdAt.toISOString(),
        description: o.description,
        photoKept: o.photoKey !== null,
        understood: o.analysis,
        confirmed: o.confirmed,
      })),
      orders: orders.map((o) => ({
        id: o.id,
        placedAt: o.placedAt.toISOString(),
        totalMinor: o.totalMinor.toString(),
        currency: o.currency,
      })),
    };
  }

  // ---- Deletion -----------------------------------------------------------------------------------

  /**
   * Deletes a customer's account for good: sign-ins, addresses, wishlist and looks go with it.
   * Orders stay, because the stores that sold them must keep their records, but the buyer record
   * is unlinked and renamed so it no longer points at a person. Store members and platform staff
   * cannot delete themselves this way: a store needs an owner, and staff accounts are removed by
   * an admin.
   */
  async deleteAccount(principal: Principal, requestId?: string): Promise<void> {
    if (Date.now() - principal.authenticatedAt.getTime() > FRESH_SIGN_IN_MINUTES * 60_000) {
      throw new AppException(
        'REAUTHENTICATION_REQUIRED',
        403,
        'Sign in again',
        `For your safety, sign in again within ${String(FRESH_SIGN_IN_MINUTES)} minutes of deleting your account.`,
      );
    }
    const stores = await this.run(principal, (tx) =>
      tx.storeMembership.count({ where: { userId: principal.userId } }),
    );
    if (stores > 0 || principal.platformRole !== 'NONE') {
      throw new AppException(
        'ACCOUNT_HAS_STORES',
        409,
        'This account runs a store',
        'Store members and platform staff cannot delete their account here. Contact support.',
      );
    }

    // Outfit photos live in storage, not in the database, so they are removed by name first.
    const outfits = await this.run(principal, (tx) =>
      tx.outfitAnalysis.findMany({
        where: { userId: principal.userId },
        select: { id: true, photoKey: true },
      }),
    );
    for (const outfit of outfits) {
      await this.storage.remove('private', outfit.photoKey ?? outfitPhotoKey(outfit.id));
      await this.storage.remove('quarantine', outfitQuarantineKey(outfit.id));
    }

    await this.tenantDb.system('customer account deletion', async (tx) => {
      await tx.customer.updateMany({
        where: { userId: principal.userId },
        data: { userId: null, displayName: 'Deleted customer' },
      });
      // Sign-ins, verification codes, addresses, wishlist, looks and outfits all go with the user row.
      await tx.user.delete({ where: { id: principal.userId } });
      await this.audit.record(
        {
          action: 'account.deleted',
          outcome: 'success',
          actorUserId: principal.userId,
          requestId,
        },
        tx,
      );
    });
  }
}
