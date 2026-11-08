'use client';

import { LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { useState } from 'react';
import { apiRequest } from '@/lib/api-client';

export function SignOutButton() {
  const t = useTranslations('seller');
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    try {
      await apiRequest('/v1/auth/sign-out', { method: 'POST', body: {} });
    } finally {
      // Leave even if the request failed: the session cookie is gone or will expire.
      router.replace('/');
      router.refresh();
    }
  }

  return (
    <button
      type="button"
      onClick={() => {
        void signOut();
      }}
      disabled={pending}
      aria-label={t('signOut')}
      title={t('signOut')}
      className="hl flex size-11 items-center justify-center disabled:opacity-55"
    >
      <LogOut aria-hidden className="mirror-rtl size-4.5" />
    </button>
  );
}
