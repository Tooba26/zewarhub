import { z } from 'zod';
import { PK_PHONE_PATTERN, provinceSchema } from './applications.js';
import type { PublicProductCard } from './public.js';

// ---- Customer accounts (M13) ----------------------------------------------------------------------

/** Limits that keep one account's lists small enough to load whole. */
export const MAX_ADDRESSES = 10;
export const MAX_WISHLIST_ITEMS = 200;
export const MAX_SAVED_LOOKS = 50;
export const MAX_LOOK_ITEMS = 12;

/** What a customer types to confirm deleting their account. */
export const DELETE_ACCOUNT_CONFIRMATION = 'DELETE';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null);

export const addressInputSchema = z.object({
  label: z.string().trim().min(1).max(40),
  recipientName: z.string().trim().min(1).max(120),
  phone: z.string().trim().regex(PK_PHONE_PATTERN, 'must be a +92 number'),
  line1: z.string().trim().min(1).max(200),
  line2: optionalText(200),
  city: z.string().trim().min(1).max(80),
  province: provinceSchema,
  postalCode: z
    .string()
    .trim()
    .regex(/^(\d{5})?$/, 'must be five digits')
    .nullable()
    .optional()
    .transform((value) => (value ? value : null)),
  isDefault: z.boolean().default(false),
});
export type AddressInput = z.input<typeof addressInputSchema>;

export interface CustomerAddress {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  province: z.infer<typeof provinceSchema>;
  postalCode: string | null;
  isDefault: boolean;
  createdAt: string;
}

export const wishlistAddSchema = z.object({
  storeId: z.uuid(),
  productId: z.uuid(),
});
export type WishlistAdd = z.infer<typeof wishlistAddSchema>;

/** A saved product. `product` is null when it is no longer on sale, so the customer can tidy up. */
export interface SavedProduct {
  storeId: string;
  productId: string;
  savedAt: string;
  product: PublicProductCard | null;
  storeName: string | null;
}

export interface Wishlist {
  items: SavedProduct[];
}

export const savedLookInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  note: optionalText(500),
  items: z.array(wishlistAddSchema).max(MAX_LOOK_ITEMS).default([]),
});
export type SavedLookInput = z.input<typeof savedLookInputSchema>;

export interface SavedLook {
  id: string;
  name: string;
  note: string | null;
  createdAt: string;
  items: SavedProduct[];
}

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  locale: z.enum(['en', 'ur']).optional(),
});
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

export const deleteAccountSchema = z.object({
  confirm: z.literal(DELETE_ACCOUNT_CONFIRMATION),
});

/** Everything ZewarHub holds about a customer, as they download it. */
export interface CustomerDataExport {
  exportedAt: string;
  format: 'zewarhub.customer-export.v1';
  account: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    phoneNumber: string | null;
    locale: string;
    twoFactorEnabled: boolean;
    createdAt: string;
  };
  signIns: {
    createdAt: string;
    expiresAt: string;
    ipAddress: string | null;
    userAgent: string | null;
  }[];
  addresses: CustomerAddress[];
  wishlist: { storeId: string; productId: string; savedAt: string }[];
  savedLooks: {
    id: string;
    name: string;
    note: string | null;
    createdAt: string;
    items: { storeId: string; productId: string }[];
  }[];
  orders: {
    id: string;
    placedAt: string;
    totalMinor: string;
    currency: string;
  }[];
}
