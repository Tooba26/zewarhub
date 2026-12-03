import { z } from 'zod';

/** Stable, machine-readable error codes. Clients branch on these, never on message text. */
export const ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'EMAIL_NOT_VERIFIED',
  'ACCOUNT_LOCKED',
  'TWO_FACTOR_REQUIRED',
  'PASSWORD_COMPROMISED',
  'FORBIDDEN',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'CONFLICT',
  'REAUTHENTICATION_REQUIRED',
  'ACCOUNT_HAS_STORES',
  'LIMIT_REACHED',
  'APPLICATION_INCOMPLETE',
  'CAPTCHA_FAILED',
  'PUBLISH_BLOCKED',
  'STOCK_INSUFFICIENT',
  'EXPORT_NOT_READY',
  'EXPORT_EXPIRED',
  'AI_LIMIT_REACHED',
  'AI_UNAVAILABLE',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'DEPENDENCY_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const fieldErrorSchema = z.object({
  path: z.string(),
  message: z.string(),
});
export type FieldError = z.infer<typeof fieldErrorSchema>;

/** RFC 9457 problem document, extended with `code`, `requestId` and optional field errors. */
export const problemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int().min(400).max(599),
  code: errorCodeSchema,
  detail: z.string().optional(),
  instance: z.string().optional(),
  requestId: z.string().optional(),
  errors: z.array(fieldErrorSchema).optional(),
  checks: z.record(z.string(), z.object({ status: z.string() })).optional(),
});
export type ProblemDetails = z.infer<typeof problemDetailsSchema>;

export const PROBLEM_CONTENT_TYPE = 'application/problem+json';
