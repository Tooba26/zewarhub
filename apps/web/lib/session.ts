import 'server-only';
import { meSchema, type Me } from '@zewarhub/contracts';
import { cookies } from 'next/headers';
import { serverApi, ServerApiError } from './server-api';

/**
 * The signed-in user, or null when there is no valid session. Throws when the API cannot answer,
 * so the page shows an error instead of wrongly treating the visitor as signed out.
 */
export async function getCurrentUser(): Promise<Me | null> {
  const jar = await cookies();
  if (!jar.getAll().some((cookie) => cookie.name.includes('zewar.'))) return null;
  try {
    return meSchema.parse(await serverApi('/v1/me'));
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 401) return null;
    throw error;
  }
}
