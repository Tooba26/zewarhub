import { z } from 'zod';

/** Background queues required by the plan. Each scales and fails independently. */
export const QUEUE_NAMES = [
  'system',
  'media',
  'reports',
  'notifications',
  'ai',
  'screening',
  'trust',
] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];

export const systemPingPayloadSchema = z.object({
  requestedAt: z.iso.datetime(),
  note: z.string().max(200).optional(),
});
export type SystemPingPayload = z.infer<typeof systemPingPayloadSchema>;

/**
 * Email that carries a one-time link. The link is built by the API, which knows the web origin, so
 * the worker only delivers it.
 */
export const authEmailPayloadSchema = z.object({
  to: z.email(),
  name: z.string().max(200),
  locale: z.enum(['en', 'ur']),
  url: z.url(),
});
export type AuthEmailPayload = z.infer<typeof authEmailPayloadSchema>;

export const staffInvitationPayloadSchema = z.object({
  to: z.email(),
  storeName: z.string().max(100),
  inviterName: z.string().max(200),
  role: z.string(),
  locale: z.enum(['en', 'ur']),
  url: z.url(),
});
export type StaffInvitationPayload = z.infer<typeof staffInvitationPayloadSchema>;

export const fileUploadedPayloadSchema = z.object({
  fileId: z.uuid(),
  storeId: z.uuid(),
});
export type FileUploadedPayload = z.infer<typeof fileUploadedPayloadSchema>;

/** Tells the store owner about a status change. Built by the API, delivered by the worker. */
export const storeStatusEmailPayloadSchema = z.object({
  to: z.email(),
  name: z.string().max(200),
  locale: z.enum(['en', 'ur']),
  storeName: z.string().max(100),
  status: z.enum([
    'SUBMITTED',
    'UNDER_REVIEW',
    'MORE_INFO_REQUIRED',
    'APPROVED',
    'REJECTED',
    'SUSPENDED',
  ]),
  /** Back under review after a rejection or suspension, rather than a first review. */
  reopened: z.boolean(),
  reason: z.string().max(2000).nullable(),
  url: z.url(),
});
export type StoreStatusEmailPayload = z.infer<typeof storeStatusEmailPayloadSchema>;

/** Runs the screening checks for a store. It only records findings; it never changes a status. */
export const storeScreenPayloadSchema = z.object({
  storeId: z.uuid(),
  trigger: z.enum(['submitted', 'staff', 'domain-verified']),
});
export type StoreScreenPayload = z.infer<typeof storeScreenPayloadSchema>;

/** Tells the owner how an appeal was decided. */
export const appealEmailPayloadSchema = z.object({
  to: z.email(),
  name: z.string().max(200),
  locale: z.enum(['en', 'ur']),
  storeName: z.string().max(100),
  outcome: z.enum(['GRANTED', 'DENIED']),
  response: z.string().max(2000),
  url: z.url(),
});
export type AppealEmailPayload = z.infer<typeof appealEmailPayloadSchema>;

/** Tells owners and managers that a variant has fallen to its low-stock level. */
export const lowStockEmailPayloadSchema = z.object({
  to: z.email(),
  name: z.string().max(200),
  locale: z.enum(['en', 'ur']),
  storeName: z.string().max(100),
  productTitle: z.string().max(140),
  variant: z.string().max(100),
  onHand: z.number().int(),
  lowThreshold: z.number().int(),
  url: z.url(),
});
export type LowStockEmailPayload = z.infer<typeof lowStockEmailPayloadSchema>;

export const mediaUploadedPayloadSchema = z.object({
  mediaId: z.uuid(),
  storeId: z.uuid(),
});
export type MediaUploadedPayload = z.infer<typeof mediaUploadedPayloadSchema>;

/** Checks and prepares a seller's try-on cut-out. */
export const tryOnUploadedPayloadSchema = z.object({
  productId: z.uuid(),
  storeId: z.uuid(),
});
export type TryOnUploadedPayload = z.infer<typeof tryOnUploadedPayloadSchema>;

/** Builds one requested report file in the background. */
export const reportExportPayloadSchema = z.object({
  exportId: z.uuid(),
  storeId: z.uuid(),
});
export type ReportExportPayload = z.infer<typeof reportExportPayloadSchema>;

/** Writes the assistant's answer to one question. */
export const aiReplyPayloadSchema = z.object({
  messageId: z.uuid(),
  storeId: z.uuid(),
  locale: z.enum(['en', 'ur']),
});
export type AiReplyPayload = z.infer<typeof aiReplyPayloadSchema>;

/** Drafts product text for the seller to accept or not. */
export const aiSuggestPayloadSchema = z.object({
  generationId: z.uuid(),
  storeId: z.uuid(),
});
export type AiSuggestPayload = z.infer<typeof aiSuggestPayloadSchema>;

/** Drafts or refreshes a product's style profile and measures its colours. */
export const styleProfilePayloadSchema = z.object({
  productId: z.uuid(),
  storeId: z.uuid(),
  /** Set when the seller asked: the draft runs even if nothing changed since the last one. */
  force: z.boolean().default(false),
});
export type StyleProfilePayload = z.infer<typeof styleProfilePayloadSchema>;

/** Who an outfit belongs to: a signed-in customer, or a browser holding its key. */
const outfitOwner = {
  outfitId: z.uuid(),
  userId: z.uuid().nullable(),
  /** The hash of the browser's key, never the key itself. */
  guestKey: z.string().length(64).nullable(),
};

/** Checks an outfit photo and reads the dress from it and the description. */
export const outfitAnalysePayloadSchema = z.object(outfitOwner);
export type OutfitAnalysePayload = z.infer<typeof outfitAnalysePayloadSchema>;

/** Finds jewellery for a confirmed outfit. */
export const outfitMatchPayloadSchema = z.object({ ...outfitOwner, matchId: z.uuid() });
export type OutfitMatchPayload = z.infer<typeof outfitMatchPayloadSchema>;

/** Recalculates rule-priced variants after a new rate for a metal. */
export const repricePayloadSchema = z.object({
  metal: z.enum(['GOLD', 'SILVER', 'PLATINUM', 'PALLADIUM']),
});
export type RepricePayload = z.infer<typeof repricePayloadSchema>;

/** Tells owners and managers that formula prices are frozen because a rate is out of date. */
export const ratesStaleEmailPayloadSchema = z.object({
  to: z.email(),
  name: z.string().max(200),
  locale: z.enum(['en', 'ur']),
  storeName: z.string().max(100),
  metal: z.enum(['GOLD', 'SILVER', 'PLATINUM', 'PALLADIUM']),
  rateDate: z.iso.datetime(),
  variants: z.number().int().min(1),
  url: z.url(),
});
export type RatesStaleEmailPayload = z.infer<typeof ratesStaleEmailPayloadSchema>;

/** Tells owners and managers about a customer's enquiry. Contact details stay in the dashboard. */
export const enquiryEmailPayloadSchema = z.object({
  to: z.email(),
  name: z.string().max(200),
  locale: z.enum(['en', 'ur']),
  storeName: z.string().max(100),
  productTitle: z.string().max(140),
  url: z.url(),
});
export type EnquiryEmailPayload = z.infer<typeof enquiryEmailPayloadSchema>;

/** Every outbox event type, its target queue and its payload schema. */
export const OUTBOX_EVENTS = {
  'system.ping': { queue: 'system', payload: systemPingPayloadSchema },
  'auth.verify-email': { queue: 'notifications', payload: authEmailPayloadSchema },
  'auth.reset-password': { queue: 'notifications', payload: authEmailPayloadSchema },
  'store.staff-invitation': { queue: 'notifications', payload: staffInvitationPayloadSchema },
  'file.uploaded': { queue: 'media', payload: fileUploadedPayloadSchema },
  'media.uploaded': { queue: 'media', payload: mediaUploadedPayloadSchema },
  'media.try-on': { queue: 'media', payload: tryOnUploadedPayloadSchema },
  'store.status-email': { queue: 'notifications', payload: storeStatusEmailPayloadSchema },
  'store.appeal-email': { queue: 'notifications', payload: appealEmailPayloadSchema },
  'store.screen': { queue: 'screening', payload: storeScreenPayloadSchema },
  'inventory.low-stock': { queue: 'notifications', payload: lowStockEmailPayloadSchema },
  'report.export': { queue: 'reports', payload: reportExportPayloadSchema },
  'ai.reply': { queue: 'ai', payload: aiReplyPayloadSchema },
  'ai.suggest': { queue: 'ai', payload: aiSuggestPayloadSchema },
  'ai.style-profile': { queue: 'ai', payload: styleProfilePayloadSchema },
  'ai.outfit-analyse': { queue: 'ai', payload: outfitAnalysePayloadSchema },
  'ai.outfit-match': { queue: 'ai', payload: outfitMatchPayloadSchema },
  'pricing.reprice': { queue: 'trust', payload: repricePayloadSchema },
  'pricing.rates-stale': { queue: 'notifications', payload: ratesStaleEmailPayloadSchema },
  'store.enquiry': { queue: 'notifications', payload: enquiryEmailPayloadSchema },
} as const satisfies Record<string, { queue: QueueName; payload: z.ZodType }>;

export type OutboxEventType = keyof typeof OUTBOX_EVENTS;
export type OutboxPayload<T extends OutboxEventType> = z.infer<
  (typeof OUTBOX_EVENTS)[T]['payload']
>;
