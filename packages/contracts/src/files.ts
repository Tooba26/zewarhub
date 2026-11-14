import { z } from 'zod';

/** Verification documents in M3. Product media joins in M7. */
export const FILE_PURPOSES = ['VERIFICATION_DOCUMENT', 'PRODUCT_VERIFICATION'] as const;
export const filePurposeSchema = z.enum(FILE_PURPOSES);

/** The only types accepted, by declared type. The worker checks the real type from the bytes. */
export const DOCUMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
export const documentTypeSchema = z.enum(DOCUMENT_TYPES);
export type DocumentType = z.infer<typeof documentTypeSchema>;

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

export const FILE_STATUSES = ['AWAITING_UPLOAD', 'SCANNING', 'CLEAN', 'REJECTED'] as const;
export const fileStatusSchema = z.enum(FILE_STATUSES);
export type FileStatus = z.infer<typeof fileStatusSchema>;

export const REJECT_REASONS = [
  'MALWARE',
  'TYPE_MISMATCH',
  'UNSUPPORTED_TYPE',
  'TOO_LARGE',
  'EMPTY',
] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export const createUploadSchema = z.object({
  purpose: filePurposeSchema,
  fileName: z.string().trim().min(1).max(255),
  contentType: documentTypeSchema,
  sizeBytes: z.number().int().min(1).max(MAX_DOCUMENT_BYTES),
});
export type CreateUpload = z.infer<typeof createUploadSchema>;

/** A one-time, short-lived permission to upload one file straight to storage. */
export const uploadTicketSchema = z.object({
  fileId: z.uuid(),
  url: z.url(),
  fields: z.record(z.string(), z.string()),
  expiresAt: z.iso.datetime(),
});
export type UploadTicket = z.infer<typeof uploadTicketSchema>;

export const fileSummarySchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  contentType: z.string(),
  sizeBytes: z.number().int(),
  status: fileStatusSchema,
  rejectReason: z.enum(REJECT_REASONS).nullable(),
  createdAt: z.iso.datetime(),
  /** Part of an application that is with ZewarHub, so it cannot be removed now. */
  locked: z.boolean(),
});
export type FileSummary = z.infer<typeof fileSummarySchema>;

export const downloadLinkSchema = z.object({
  url: z.url(),
  expiresAt: z.iso.datetime(),
});
export type DownloadLink = z.infer<typeof downloadLinkSchema>;
