import { HttpException, HttpStatus } from '@nestjs/common';
import type { ErrorCode, FieldError, ProblemDetails } from '@zewarhub/contracts';
import { AppException } from './app.exception.js';

const STATUS_CODES: Record<number, { code: ErrorCode; title: string }> = {
  400: { code: 'BAD_REQUEST', title: 'Bad request' },
  401: { code: 'UNAUTHENTICATED', title: 'Authentication required' },
  403: { code: 'FORBIDDEN', title: 'Not allowed' },
  404: { code: 'NOT_FOUND', title: 'Not found' },
  405: { code: 'METHOD_NOT_ALLOWED', title: 'Method not allowed' },
  409: { code: 'CONFLICT', title: 'Conflict' },
  413: { code: 'PAYLOAD_TOO_LARGE', title: 'Payload too large' },
  429: { code: 'RATE_LIMITED', title: 'Too many requests' },
  503: { code: 'DEPENDENCY_UNAVAILABLE', title: 'Service unavailable' },
};

const INTERNAL = { code: 'INTERNAL_ERROR' as const, title: 'Internal server error' };

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

/** `StandardSchemaValidationPipe` reports issues as `path: message` strings. */
function parseFieldErrors(message: unknown): FieldError[] | undefined {
  if (!Array.isArray(message) || message.length === 0) return undefined;
  return message.map((item) => {
    const text = String(item);
    const separator = text.indexOf(': ');
    return separator === -1
      ? { path: '', message: text }
      : { path: text.slice(0, separator), message: text.slice(separator + 2) };
  });
}

function parseChecks(body: Record<string, unknown> | undefined) {
  const details = record(body?.['details']);
  if (!details) return undefined;
  const checks: Record<string, { status: string }> = {};
  for (const [name, value] of Object.entries(details)) {
    const status = record(value)?.['status'];
    checks[name] = { status: typeof status === 'string' ? status : 'unknown' };
  }
  return checks;
}

/**
 * Converts any thrown value into an RFC 9457 document. Only `HttpException`s reveal anything to
 * the client, and 5xx messages are always replaced, so internal errors cannot leak.
 */
export function toProblem(
  error: unknown,
  context: { instance?: string; requestId?: string },
): ProblemDetails {
  const base = {
    type: 'about:blank',
    ...(context.instance ? { instance: context.instance } : {}),
    ...(context.requestId ? { requestId: context.requestId } : {}),
  };

  if (error instanceof AppException) {
    return {
      ...base,
      title: error.title,
      status: error.getStatus(),
      code: error.code,
      ...(error.detail ? { detail: error.detail } : {}),
      ...(error.fieldErrors ? { errors: error.fieldErrors } : {}),
    };
  }

  if (error instanceof HttpException) {
    const status = error.getStatus();
    if (status >= 500 && status !== 503) {
      return { ...base, ...INTERNAL, status };
    }

    const known = STATUS_CODES[status] ?? {
      code: status >= 500 ? INTERNAL.code : ('BAD_REQUEST' as const),
      title: 'Request failed',
    };
    const body = record(error.getResponse());
    const fieldErrors = status === 400 ? parseFieldErrors(body?.['message']) : undefined;
    const checks = status === 503 ? parseChecks(body) : undefined;

    if (fieldErrors) {
      return {
        ...base,
        title: 'Validation failed',
        status,
        code: 'VALIDATION_FAILED',
        errors: fieldErrors,
      };
    }
    return { ...base, ...known, status, ...(checks ? { checks } : {}) };
  }

  return { ...base, ...INTERNAL, status: HttpStatus.INTERNAL_SERVER_ERROR };
}
