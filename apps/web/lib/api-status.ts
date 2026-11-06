import { apiMetaSchema, type ApiMeta } from '@zewarhub/contracts';

export type ApiStatus = { state: 'connected'; meta: ApiMeta } | { state: 'unavailable' };

const TIMEOUT_MS = 3000;

/** Reads API metadata. Any failure means "unavailable", and the page still renders. */
export async function fetchApiStatus(
  apiBaseUrl: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<ApiStatus> {
  if (!apiBaseUrl) return { state: 'unavailable' };
  try {
    const response = await fetchImpl(new URL('/v1/meta', apiBaseUrl), {
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return { state: 'unavailable' };
    return { state: 'connected', meta: apiMetaSchema.parse(await response.json()) };
  } catch {
    return { state: 'unavailable' };
  }
}
