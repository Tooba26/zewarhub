import 'server-only';
import { cookies } from 'next/headers';

const TIMEOUT_MS = 5000;

export class ServerApiError extends Error {
  constructor(readonly status: number) {
    super(`API request failed with status ${String(status)}`);
  }
}

/**
 * Reads from the API on behalf of the visitor, with their own session cookies. Every route still
 * checks access itself; this only decides what the page shows.
 */
export async function serverApi<T>(path: string): Promise<T> {
  const apiBaseUrl = process.env['API_INTERNAL_URL'];
  if (!apiBaseUrl) throw new Error('API_INTERNAL_URL is not configured');

  const jar = await cookies();
  const cookieHeader = jar
    .getAll()
    .filter((cookie) => cookie.name.includes('zewar.'))
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');

  const response = await fetch(new URL(path, apiBaseUrl), {
    headers: cookieHeader ? { cookie: cookieHeader } : {},
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new ServerApiError(response.status);
  // A null result arrives as an empty body.
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}
