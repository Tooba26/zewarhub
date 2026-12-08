import type { ErrorCode, ProblemDetails } from '@zewarhub/contracts';

/** A failed API call, always shaped as a problem document, whatever actually went wrong. */
export class ApiError extends Error {
  constructor(readonly problem: ProblemDetails) {
    super(problem.detail ?? problem.title);
    this.name = 'ApiError';
  }

  get code(): ErrorCode {
    return this.problem.code;
  }
}

function fallbackProblem(status: number, path: string): ProblemDetails {
  // A proxy or gateway answers in plain text when the API itself is down. Treat that, and any
  // network failure, as the service being unavailable rather than as a client mistake.
  const unavailable = status === 0 || status >= 500;
  return {
    type: 'about:blank',
    title: unavailable ? 'Service unavailable' : 'Request failed',
    status: status === 0 ? 503 : status,
    code: unavailable ? 'DEPENDENCY_UNAVAILABLE' : 'BAD_REQUEST',
    instance: path,
  };
}

function isProblem(value: unknown): value is ProblemDetails {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { code?: unknown }).code === 'string' &&
    typeof (value as { status?: unknown }).status === 'number'
  );
}

/**
 * Calls the API through the web app's same-origin `/api` proxy, so session cookies travel with the
 * request and no cross-origin setup is needed.
 */
export async function apiRequest<T>(
  path: string,
  init: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    /** A body sent as is, such as a CSV file, instead of JSON. */
    raw?: { body: string; contentType: string };
    /** Extra request headers, such as the key that proves an outfit belongs to this browser. */
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  const url = `/api${path}`;
  const hasBody = init.body !== undefined || init.raw !== undefined;
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method ?? (hasBody ? 'POST' : 'GET'),
      credentials: 'same-origin',
      headers: {
        ...init.headers,
        ...(init.raw
          ? { 'content-type': init.raw.contentType }
          : init.body === undefined
            ? {}
            : { 'content-type': 'application/json' }),
      },
      ...(init.raw
        ? { body: init.raw.body }
        : init.body === undefined
          ? {}
          : { body: JSON.stringify(init.body) }),
    });
  } catch {
    throw new ApiError(fallbackProblem(0, url));
  }

  const text = await response.text();
  let parsed: unknown = undefined;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    // Not JSON, which happens when something in front of the API answered instead.
  }

  if (!response.ok) {
    throw new ApiError(isProblem(parsed) ? parsed : fallbackProblem(response.status, url));
  }
  return parsed as T;
}

/** Only same-site paths inside the current language, so a link cannot redirect elsewhere. */
export function safeNextPath(
  next: string | null | undefined,
  locale: string,
  home = '/seller',
): string {
  const fallback = `/${locale}${home}`;
  if (!next || !next.startsWith(`/${locale}/`) || next.startsWith('//') || next.includes('\\')) {
    return fallback;
  }
  return next;
}
