'use client';

import type { ErrorCode } from '@zewarhub/contracts';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/feedback';

const KNOWN = new Set<string>([
  'INVALID_CREDENTIALS',
  'EMAIL_NOT_VERIFIED',
  'ACCOUNT_LOCKED',
  'RATE_LIMITED',
  'DEPENDENCY_UNAVAILABLE',
  'FORBIDDEN',
  'UNAUTHENTICATED',
  'VALIDATION_FAILED',
  'PASSWORD_COMPROMISED',
  'CONFLICT',
  'REAUTHENTICATION_REQUIRED',
  'ACCOUNT_HAS_STORES',
  'LIMIT_REACHED',
  'NOT_FOUND',
  'STOCK_INSUFFICIENT',
]);

/**
 * Translates an error code into a message. Unknown codes get a general message, so no server text
 * is ever shown to the user.
 */
export function FormError({ code }: { code: ErrorCode | null }) {
  const t = useTranslations('auth.errors');
  if (!code) return null;
  const key = (KNOWN.has(code) ? code : 'GENERIC') as
    | 'INVALID_CREDENTIALS'
    | 'EMAIL_NOT_VERIFIED'
    | 'ACCOUNT_LOCKED'
    | 'RATE_LIMITED'
    | 'DEPENDENCY_UNAVAILABLE'
    | 'FORBIDDEN'
    | 'UNAUTHENTICATED'
    | 'VALIDATION_FAILED'
    | 'PASSWORD_COMPROMISED'
    | 'CONFLICT'
    | 'REAUTHENTICATION_REQUIRED'
    | 'ACCOUNT_HAS_STORES'
    | 'LIMIT_REACHED'
    | 'NOT_FOUND'
    | 'STOCK_INSUFFICIENT'
    | 'GENERIC';
  return (
    <div role="alert">
      <Alert tone="danger" title={t(key)} />
    </div>
  );
}
