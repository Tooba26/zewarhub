'use client';

import { CircleAlert, LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LinkButton } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';
import { SIGN_IN_PATH, parsePortal } from '@/lib/portal';

/**
 * Email clients and link scanners may open a link before the person does. The token is used only
 * once the page runs in a real browser, and the person is then sent on to sign in.
 */
export function VerifyEmail() {
  const t = useTranslations('auth');
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get('token');
  const signIn = SIGN_IN_PATH[parsePortal(params.get('portal'))];
  const [failed, setFailed] = useState(!token);
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    apiRequest(`/v1/auth/verify-email?token=${encodeURIComponent(token)}`)
      .then(() => {
        router.replace(`${signIn}?verified=1`);
      })
      .catch(() => {
        setFailed(true);
      });
  }, [token, router, signIn]);

  if (failed) {
    return (
      <div className="flex flex-col items-start gap-4">
        <CircleAlert aria-hidden className="text-danger size-12" />
        <h1 className="t-title">{t('verifyFailedTitle')}</h1>
        <p className="text-muted">{t('verifyFailedBody')}</p>
        <LinkButton href={signIn}>{t('signInAction')}</LinkButton>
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
