import 'server-only';
import { cookies, headers } from 'next/headers';

const TIMEOUT_MS = 5000;

export class ServerApiError extends Error {
  constructor(readonly status: number) {
    super(`API request failed with status ${String(status)}`);
  }
}

/**
 * The visitor's address and browser, passed on so the API's rate limits and view counts see the
 * visitor rather than this server. Only the last address in X-Forwarded-For is used: it is the one
 * the proxy in front of the web app appended, so a visitor cannot choose it. The API trusts one hop
 * for it (`TRUST_PROXY_HOPS`), exactly as for browser calls through the web app's `/api` proxy.
 */
export async function visitorHeaders(): Promise<Record<string, string>> {
  const incoming = await headers();
  const out: Record<string, string> = {};
  const client = incoming.get('x-forwarded-for')?.split(',').at(-1)?.trim();
  if (client) out['x-forwarded-for'] = client;
  const agent = incoming.get('user-agent');
  if (agent) out['user-agent'] = agent.slice(0, 300);
  return out;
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
    headers: { ...(cookieHeader ? { cookie: cookieHeader } : {}), ...(await visitorHeaders()) },
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new ServerApiError(response.status);
  // A null result arrives as an empty body.
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}
