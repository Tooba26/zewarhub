import { z } from 'zod';

// ---- Limits (ADR 0009) ----------------------------------------------------------------------------

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
export const MEDIA_TYPES = [...IMAGE_TYPES, ...VIDEO_TYPES] as const;
export const mediaTypeSchema = z.enum(MEDIA_TYPES);
export type MediaType = z.infer<typeof mediaTypeSchema>;

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 40_000_000;
export const MIN_IMAGE_SIDE = 300;
export const MAX_VIDEO_SECONDS = 60;
export const MAX_MEDIA_PER_PRODUCT = 12;
export const MAX_VIDEOS_PER_PRODUCT = 2;

export const isVideoType = (type: string) => (VIDEO_TYPES as readonly string[]).includes(type);
export const maxBytesFor = (type: string) =>
  isVideoType(type) ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;

export const MEDIA_KINDS = ['IMAGE', 'VIDEO'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export const MEDIA_STATUSES = [
  'AWAITING_UPLOAD',
  'PROCESSING',
  'READY',
  'REJECTED',
  'FAILED',
] as const;
export type MediaStatus = (typeof MEDIA_STATUSES)[number];

export const MEDIA_REJECT_REASONS = [
  'TOO_LARGE',
  'EMPTY',
  'MALWARE',
  'UNSUPPORTED_TYPE',
  'TYPE_MISMATCH',
  'TOO_SMALL',
  'TOO_MANY_PIXELS',
  'TOO_LONG',
  'UNREADABLE',
] as const;
export type MediaRejectReason = (typeof MEDIA_REJECT_REASONS)[number];

// ---- AI disclosure --------------------------------------------------------------------------------

/** Ordered from least to most AI involvement. */
export const AI_DISCLOSURES = ['NOT_AI', 'AI_EDITED', 'AI_GENERATED'] as const;
export const aiDisclosureSchema = z.enum(AI_DISCLOSURES);
export type AiDisclosure = z.infer<typeof aiDisclosureSchema>;

export const AI_SIGNAL_KINDS = [
  /** Content Credentials are present. Not verified cryptographically. */
  'C2PA_MANIFEST',
  /** The credentials name an AI source type, such as trainedAlgorithmicMedia. */
  'C2PA_AI_SOURCE',
  /** IPTC or XMP metadata names an AI source type. */
  'IPTC_AI_SOURCE',
  /** A software or creator tag names a known AI tool. */
  'AI_SOFTWARE_TAG',
  /** A configured detection service returned a score. */
  'DETECTOR',
] as const;
export type AiSignalKind = (typeof AI_SIGNAL_KINDS)[number];

export const aiSignalSchema = z.object({
  kind: z.enum(AI_SIGNAL_KINDS),
  suggests: aiDisclosureSchema.nullable(),
  detail: z.string(),
  score: z.number().nullable(),
});
export type AiSignal = z.infer<typeof aiSignalSchema>;

const rank = (d: AiDisclosure) => AI_DISCLOSURES.indexOf(d);

/** The most AI involvement any signal points to, or null when none points anywhere. */
export function suggestedDisclosure(signals: Pick<AiSignal, 'suggests'>[]): AiDisclosure | null {
  let best: AiDisclosure | null = null;
  for (const s of signals) {
    if (s.suggests && (best === null || rank(s.suggests) > rank(best))) best = s.suggests;
  }
  return best;
}

/** Signals suggest more AI than the seller declared. Saying more than the signals is never flagged. */
export function disclosureMismatch(
  declared: AiDisclosure,
  suggested: AiDisclosure | null,
): boolean {
  return suggested !== null && rank(suggested) > rank(declared);
}

// ---- Uploads and media items ----------------------------------------------------------------------

export const createMediaUploadSchema = z
  .object({
    fileName: z.string().min(1).max(255),
    contentType: mediaTypeSchema,
    sizeBytes: z.number().int().min(1).max(MAX_VIDEO_BYTES),
    aiDisclosure: aiDisclosureSchema,
  })
  .refine((v) => v.sizeBytes <= maxBytesFor(v.contentType), {
    path: ['sizeBytes'],
    message: 'File too large',
  });
export type CreateMediaUpload = z.infer<typeof createMediaUploadSchema>;

export const mediaUploadTicketSchema = z.object({
  mediaId: z.uuid(),
  url: z.string(),
  fields: z.record(z.string(), z.string()),
  expiresAt: z.iso.datetime(),
});
export type MediaUploadTicket = z.infer<typeof mediaUploadTicketSchema>;

const alt = z.string().trim().max(200).nullable();

export const updateMediaSchema = z.object({
  aiDisclosure: aiDisclosureSchema.optional(),
  altEn: alt.optional(),
  altUr: alt.optional(),
});
export type UpdateMedia = z.infer<typeof updateMediaSchema>;

export const reorderMediaSchema = z.object({
  order: z.array(z.uuid()).min(1).max(MAX_MEDIA_PER_PRODUCT),
});
export type ReorderMedia = z.infer<typeof reorderMediaSchema>;

export const DISPUTE_STATUSES = ['OPEN', 'UPHELD', 'DISMISSED'] as const;
export const disputeStatusSchema = z.enum(DISPUTE_STATUSES);
export type DisputeStatus = z.infer<typeof disputeStatusSchema>;

export const mediaDisputeSchema = z.object({
  id: z.uuid(),
  status: disputeStatusSchema,
  declared: aiDisclosureSchema,
  suggested: aiDisclosureSchema,
  corrected: aiDisclosureSchema.nullable(),
  note: z.string().nullable(),
  openedAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
});
export type MediaDispute = z.infer<typeof mediaDisputeSchema>;

export const mediaUrlsSchema = z.object({
  thumb: z.string().nullable(),
  medium: z.string().nullable(),
  large: z.string().nullable(),
  video: z.string().nullable(),
  poster: z.string().nullable(),
});
export type MediaUrls = z.infer<typeof mediaUrlsSchema>;

export const mediaItemSchema = z.object({
  id: z.uuid(),
  kind: z.enum(MEDIA_KINDS),
  status: z.enum(MEDIA_STATUSES),
  rejectReason: z.enum(MEDIA_REJECT_REASONS).nullable(),
  fileName: z.string(),
  position: z.number().int(),
  aiDisclosure: aiDisclosureSchema,
  altEn: z.string().nullable(),
  altUr: z.string().nullable(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  durationMs: z.number().int().nullable(),
  /** Short-lived links, refreshed with every read. */
  urls: mediaUrlsSchema,
  signals: z.array(aiSignalSchema),
  suggested: aiDisclosureSchema.nullable(),
  /** Signals suggest more AI than declared. A warning only: it never blocks. */
  mismatch: z.boolean(),
  dispute: mediaDisputeSchema.nullable(),
  createdAt: z.iso.datetime(),
});
export type MediaItem = z.infer<typeof mediaItemSchema>;

// ---- Staff: disputes ------------------------------------------------------------------------------

export const resolveDisputeSchema = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('UPHELD'),
    corrected: aiDisclosureSchema,
    note: z.string().trim().min(10).max(1000),
  }),
  z.object({
    outcome: z.literal('DISMISSED'),
    note: z.string().trim().min(10).max(1000),
  }),
]);
export type ResolveDispute = z.infer<typeof resolveDisputeSchema>;

export const disputeSummarySchema = mediaDisputeSchema.extend({
  storeId: z.uuid(),
  storeName: z.string(),
  productId: z.uuid(),
  productTitle: z.string(),
  mediaId: z.uuid(),
  mediaKind: z.enum(MEDIA_KINDS),
  previewUrl: z.string().nullable(),
  signals: z.array(aiSignalSchema),
  currentDisclosure: aiDisclosureSchema,
});
export type DisputeSummary = z.infer<typeof disputeSummarySchema>;
