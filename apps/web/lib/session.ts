import 'server-only';
import { meSchema, type Me } from '@zewarhub/contracts';
import { cookies } from 'next/headers';

const TIMEOUT_MS = 5000;

/**
 * The signed-in user, read from the API with the browser's own cookies. Returns null when there is
 * no valid session. Throws when the API cannot answer, so the page shows an error instead of
 * wrongly treating the visitor as signed out.
 *
 * This only decides what to render. Every API route still checks the session itself.
 */
export async function getCurrentUser(): Promise<Me | null> {
  const apiBaseUrl = process.env['API_INTERNAL_URL'];
  if (!apiBaseUrl) throw new Error('API_INTERNAL_URL is not configured');

  const jar = await cookies();
  const cookieHeader = jar
    .getAll()
    .filter((cookie) => cookie.name.includes('zewar.'))
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');
  if (!cookieHeader) return null;

  const response = await fetch(new URL('/v1/me', apiBaseUrl), {
    headers: { cookie: cookieHeader },
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Session check failed with status ${String(response.status)}`);
  return meSchema.parse(await response.json());
}
