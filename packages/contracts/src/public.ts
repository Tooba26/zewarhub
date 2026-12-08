import { z } from 'zod';
import type { AiDisclosure } from './media.js';
import type { PublicStore } from './screening.js';
import type { PublicTryOn } from './try-on.js';
import type {
  StorePolicies,
  TrustCriterion,
  VerificationKind,
  VerificationLevel,
} from './trust.js';

// ---- Public store and product pages (P1, plan section 11) -----------------------------------------

/** Products per page on a store's public page. */
export const PUBLIC_PAGE_SIZE = 24;

export interface PublicTrust {
  score: number;
  criteria: TrustCriterion[];
  computedAt: string;
}

export interface PublicStoreDetail extends PublicStore {
  /** Approved stores only. */
  trust: PublicTrust | null;
  policies: StorePolicies | null;
  productCount: number;
}

export interface PublicImage {
  url: string;
  width: number | null;
  height: number | null;
  altEn: string | null;
  altUr: string | null;
}

export interface PublicProductCard {
  id: string;
  titleEn: string;
  titleUr: string | null;
  productType: string;
  /** The lowest variant price, in paisa. */
  fromPriceMinor: number;
  currency: string;
  image: PublicImage | null;
}

export interface PublicProductList {
  items: PublicProductCard[];
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
}

export interface PublicMedia {
  id: string;
  kind: 'IMAGE' | 'VIDEO';
  /** The largest rendition for images; the MP4 for videos. */
  url: string;
  /** A smaller image for thumbnails, or the video's poster frame. */
  thumbUrl: string | null;
  width: number | null;
  height: number | null;
  altEn: string | null;
  altUr: string | null;
  /** Always shown: the seller's own statement about AI use. */
  aiDisclosure: AiDisclosure;
}

export interface PublicVariant {
  id: string;
  label: string | null;
  size: string | null;
  priceMinor: number;
  inStock: boolean;
  netWeightMg: number | null;
  grossWeightMg: number | null;
  /** The price follows the metal rate; `rateDate` says from when. */
  ratePriced: boolean;
  rateDate: string | null;
}

export interface PublicVerification {
  kind: VerificationKind;
  issuer: string;
  number: string;
  issuedOn: string | null;
  level: VerificationLevel;
}

export interface PublicProduct {
  id: string;
  store: { id: string; name: string; trustScore: number | null };
  productType: string;
  titleEn: string;
  titleUr: string | null;
  descriptionEn: string | null;
  descriptionUr: string | null;
  category: { nameEn: string; nameUr: string } | null;
  tags: string[];
  details: {
    metal: string | null;
    fineness: number | null;
    hallmark: string | null;
    gemstones: { kind: string; count: number; carats: number | null }[];
    baseMaterial: string | null;
    plating: string | null;
    stones: string | null;
    material: string | null;
    maker: string | null;
    technique: string | null;
    dimensionsMm: [number | null, number | null, number | null] | null;
  };
  variants: PublicVariant[];
  media: PublicMedia[];
  verifications: PublicVerification[];
  /** Present when the piece can be tried on in the browser. */
  tryOn: PublicTryOn | null;
  currency: string;
}

// ---- Enquiries ------------------------------------------------------------------------------------

/** Enquiries one address may send in an hour, across all stores. */
export const ENQUIRIES_PER_HOUR = 5;

const phonePattern = /^\+?[0-9][0-9 -]{6,18}$/;

export const enquirySchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.email().trim().toLowerCase().max(254).optional(),
    phone: z.string().trim().regex(phonePattern).optional(),
    message: z.string().trim().min(10).max(1000),
    variantId: z.uuid().optional(),
    /** The CAPTCHA token from the form. */
    captcha: z.string().min(1).max(4096),
  })
  .strict()
  .refine((e) => e.email !== undefined || e.phone !== undefined, {
    path: ['email'],
    message: 'Give an email address or a phone number',
  });
export type EnquiryInput = z.infer<typeof enquirySchema>;

export const ENQUIRY_STATUSES = ['NEW', 'HANDLED'] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

export interface Enquiry {
  id: string;
  productId: string;
  productTitle: string;
  variantLabel: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  message: string;
  status: EnquiryStatus;
  createdAt: string;
}

export const enquiryStatusSchema = z.object({ status: z.enum(ENQUIRY_STATUSES) });

// ---- Marketplace feed (buyer home page) -----------------------------------------------------------

/** Pieces per page on the buyer home page. */
export const FEED_PAGE_SIZE = 24;

export interface FeedItem extends PublicProductCard {
  storeId: string;
  storeName: string;
}

export interface MarketplaceFeed {
  items: FeedItem[];
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
}
