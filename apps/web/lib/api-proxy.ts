const API_PREFIX = '/api/';

/** Maps same-origin `/api/v1/x?y=1` to `<api>/v1/x?y=1`. Returns null for any other path. */
export function apiTargetFor(
  url: { pathname: string; search: string },
  apiBaseUrl: string | undefined,
): URL | null {
  if (!url.pathname.startsWith(API_PREFIX)) return null;
  if (!apiBaseUrl) throw new Error('API_INTERNAL_URL is not configured');

  const target = new URL(apiBaseUrl);
  target.pathname = url.pathname.slice(API_PREFIX.length - 1);
  target.search = url.search;
  return target;
}
