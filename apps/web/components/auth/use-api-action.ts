'use client';

import type { ErrorCode } from '@zewarhub/contracts';
import { useState } from 'react';
import { ApiError } from '@/lib/api-client';

/**
 * Runs one API call at a time and keeps its error code, which forms turn into a translated
 * message. Unexpected errors are reported as the service being unavailable, never shown raw.
 */
export function useApiAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);

  async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    setPending(true);
    setError(null);
    try {
      return await action();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.code : 'DEPENDENCY_UNAVAILABLE');
      return undefined;
    } finally {
      setPending(false);
    }
  }

  return { pending, error, setError, run };
}
