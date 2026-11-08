'use client';

import { CircleAlert, LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LinkButton } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

/**
 * Email clients and link scanners may open a link before the person does. The token is used only
 * once the page runs in a real browser, and the person is then sent on to sign in.
 */
export function VerifyEmail() {
  const t = useTranslations('auth');
  const router = useRouter();
  const token = useSearchParams().get('token');
  const [failed, setFailed] = useState(!token);
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    apiRequest(`/v1/auth/verify-email?token=${encodeURIComponent(token)}`)
      .then(() => {
        router.replace('/sign-in?verified=1');
      })
      .catch(() => {
        setFailed(true);
      });
  }, [token, router]);

  if (failed) {
    return (
      <div className="flex flex-col items-start gap-4">
        <CircleAlert aria-hidden className="text-danger size-12" />
        <h1 className="t-title">{t('verifyFailedTitle')}</h1>
        <p className="text-muted">{t('verifyFailedBody')}</p>
        <LinkButton href="/sign-in">{t('signInAction')}</LinkButton>
      </div>
    );
  }

  return (
    <div role="status" className="flex flex-col items-start gap-4">
      <LoaderCircle aria-hidden className="spinner text-gold-text size-12" />
      <h1 className="t-title">{t('verifyTitle')}</h1>
    </div>
  );
}
