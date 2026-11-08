'use client';

import { UserPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button, LinkButton } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/client-form';
import { Case } from '@/components/ui/content';
import { Alert } from '@/components/ui/feedback';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

export function AcceptInvitation() {
  const t = useTranslations('seller');
  const router = useRouter();
  const token = useSearchParams().get('token');
  const { pending, error, run } = useApiAction();
  const hydrated = useHydrated();

  async function accept() {
    if (!token) return;
    const store = await run(() =>
      apiRequest<{ id: string }>('/v1/invitations/accept', { body: { token } }),
    );
    if (store) router.push(`/seller/stores/${store.id}/team`);
  }

  // A link someone opens is not acted on until they press the button, so a mail scanner cannot
  // accept an invitation on their behalf.
  return (
    <Case className="flex max-w-xl flex-col items-start gap-4">
      <UserPlus aria-hidden className="text-gold-text size-10" />
      <h1 className="t-title">{t('invitationTitle')}</h1>
      {!token || error === 'NOT_FOUND' ? (
        <>
          <Alert tone="danger" title={t('invitationInvalid')} />
          <LinkButton href="/seller" variant="secondary">
            {t('navOverview')}
          </LinkButton>
        </>
      ) : error === 'FORBIDDEN' ? (
        <Alert tone="danger" title={t('invitationWrongAccount')} />
      ) : (
        <>
          <p className="text-muted">{t('invitationBody')}</p>
          {error ? <Alert tone="danger" title={t('invitationError')} /> : null}
          <Button
            loading={pending}
            disabled={!hydrated}
            onClick={() => {
              void accept();
            }}
          >
            {t('invitationAccept')}
          </Button>
        </>
      )}
    </Case>
  );
}
