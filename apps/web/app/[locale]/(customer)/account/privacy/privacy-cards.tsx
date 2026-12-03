'use client';

import { DELETE_ACCOUNT_CONFIRMATION } from '@zewarhub/contracts';
import { Download, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button, LinkButton } from '@/components/ui/button';
import { ClientForm } from '@/components/ui/client-form';
import { Case, GemChip } from '@/components/ui/content';
import { Alert } from '@/components/ui/feedback';
import { TextField } from '@/components/ui/field';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

export function ExportCard() {
  const t = useTranslations('account');
  const { pending, error, run } = useApiAction();
  const [done, setDone] = useState(false);

  async function download() {
    setDone(false);
    const data = await run(() => apiRequest<{ exportedAt: string }>('/v1/me/export'));
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `zewarhub-data-${data.exportedAt.slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setDone(true);
  }

  return (
    <Case gem="jade" className="flex flex-col items-start gap-3">
      <div className="flex items-center gap-3">
        <GemChip icon={Download} />
        <h2 className="t-heading">{t('exportTitle')}</h2>
      </div>
      <p className="text-muted">{t('exportBody')}</p>
      <FormError code={error} />
      <Button variant="secondary" loading={pending} onClick={() => void download()}>
        <Download aria-hidden className="size-4" />
        {t('exportAction')}
      </Button>
      {done ? (
        <p role="status" className="text-muted">
          {t('exportDone')}
        </p>
      ) : null}
    </Case>
  );
}

export function DeleteAccountCard({ blocked }: { blocked: boolean }) {
  const t = useTranslations('account');
  const locale = useLocale();
  const router = useRouter();
  const { pending, error, run } = useApiAction();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [deleted, setDeleted] = useState(false);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await run(() =>
      apiRequest('/v1/me/delete', { body: { confirm: typed } }).then(() => true),
    );
    if (!result) return;
    setDeleted(true);
    window.setTimeout(() => {
      router.replace('/');
      router.refresh();
    }, 1500);
  }

  if (deleted) {
    return (
      <div role="status">
        <Alert tone="success" title={t('deleted')} />
      </div>
    );
  }

  return (
    <Case gem="ruby" className="flex flex-col items-start gap-3">
      <div className="flex items-center gap-3">
        <GemChip icon={Trash2} />
        <h2 className="t-heading">{t('deleteTitle')}</h2>
      </div>
      <p className="text-muted">{blocked ? t('deleteStoresBody') : t('deleteBody')}</p>
      {blocked ? null : open ? (
        <ClientForm onSubmit={submit} noValidate className="flex w-full flex-col gap-4">
          {error === 'REAUTHENTICATION_REQUIRED' ? (
            <Alert tone="warning" title={t('deleteFresh')}>
              <LinkButton
                href={`/sign-in?next=${encodeURIComponent(`/${locale}/account/privacy`)}`}
                variant="secondary"
                size="sm"
                className="mt-2"
              >
                {t('signInAgain')}
              </LinkButton>
            </Alert>
          ) : (
            <FormError code={error} />
          )}
          <TextField
            label={t('deleteConfirmLabel')}
            dir="ltr"
            autoComplete="off"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
            }}
          />
          <div className="flex gap-2">
            <Button
              type="submit"
              variant="danger"
              loading={pending}
              disabled={typed !== DELETE_ACCOUNT_CONFIRMATION}
            >
              {t('deleteConfirm')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setOpen(false);
                setTyped('');
              }}
            >
              {t('cancel')}
            </Button>
          </div>
        </ClientForm>
      ) : (
        <Button
          variant="danger"
          onClick={() => {
            setOpen(true);
          }}
        >
          {t('deleteAction')}
        </Button>
      )}
    </Case>
  );
}
