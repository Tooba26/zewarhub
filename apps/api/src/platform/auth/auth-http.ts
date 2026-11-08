import type { ErrorCode, ProblemDetails } from '@zewarhub/contracts';

/** Better Auth codes that clients need to tell apart. Everything else maps by HTTP status. */
const CODE_MAP: Record<string, ErrorCode> = {
  INVALID_EMAIL_OR_PASSWORD: 'INVALID_CREDENTIALS',
  INVALID_PASSWORD: 'INVALID_CREDENTIALS',
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  ACCOUNT_TEMPORARILY_LOCKED: 'ACCOUNT_LOCKED',
  PASSWORD_COMPROMISED: 'PASSWORD_COMPROMISED',
};

const STATUS_MAP: Record<number, { code: ErrorCode; title: string }> = {
  400: { code: 'BAD_REQUEST', title: 'Bad request' },
  401: { code: 'UNAUTHENTICATED', title: 'Authentication required' },
  403: { code: 'FORBIDDEN', title: 'Not allowed' },
  404: { code: 'NOT_FOUND', title: 'Not found' },
  413: { code: 'PAYLOAD_TOO_LARGE', title: 'Payload too large' },
  422: { code: 'VALIDATION_FAILED', title: 'Validation failed' },
  429: { code: 'RATE_LIMITED', title: 'Too many requests' },
  503: { code: 'DEPENDENCY_UNAVAILABLE', title: 'Service unavailable' },
};

/** Converts Better Auth's error bodies into the same problem documents every other route sends. */
export function toAuthProblem(
  status: number,
  body: unknown,
  instance: string,
  requestId: string | undefined,
): ProblemDetails {
  const source = (typeof body === 'object' && body !== null ? body : {}) as {
    code?: unknown;
    message?: unknown;
  };
  const mapped = typeof source.code === 'string' ? CODE_MAP[source.code] : undefined;
  const byStatus = STATUS_MAP[status];
  const isServerError = status >= 500 && status !== 503;
  return {
    type: 'about:blank',
    title: isServerError ? 'Internal server error' : (byStatus?.title ?? 'Request failed'),
    status,
    code: mapped ?? (isServerError ? 'INTERNAL_ERROR' : (byStatus?.code ?? 'BAD_REQUEST')),
    // Server error text may describe internals, so it is never passed to the client.
    ...(!isServerError && typeof source.message === 'string' ? { detail: source.message } : {}),
    instance,
    ...(requestId ? { requestId } : {}),
  };
}
