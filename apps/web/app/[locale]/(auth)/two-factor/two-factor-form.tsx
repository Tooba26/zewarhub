'use client';

import { ClientForm } from '@/components/ui/client-form';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Checkbox, TextField } from '@/components/ui/field';
import { Link } from '@/i18n/navigation';
import { apiRequest, safeNextPath } from '@/lib/api-client';
import { PORTAL_HOME, SIGN_IN_PATH, parsePortal } from '@/lib/portal';

export function TwoFactorForm() {
  const t = useTranslations('auth');
  const locale = useLocale();
  const params = useSearchParams();
  const portal = parsePortal(params.get('portal'));
  const next = safeNextPath(params.get('next'), locale, PORTAL_HOME[portal]);
  const { pending, error, run } = useApiAction();
  const [useBackup, setUseBackup] = useState(false);
  const [code, setCode] = useState('');
  const [trustDevice, setTrustDevice] = useState(false);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const path = useBackup
      ? '/v1/auth/two-factor/verify-backup-code'
      : '/v1/auth/two-factor/verify-totp';
    const result = await run(() => apiRequest(path, { body: { code: code.trim(), trustDevice } }));
    if (result !== undefined) window.location.assign(next);
  }

  return (
    <>
      <div>
        <h1 className="t-title">{t('twoFactorTitle')}</h1>
        <p className="text-muted mt-1">{useBackup ? t('backupLead') : t('twoFactorLead')}</p>
      </div>
      {error === 'UNAUTHENTICATED' || error === 'BAD_REQUEST' ? (
        <FormError code={error === 'BAD_REQUEST' ? 'INVALID_CREDENTIALS' : error} />
      ) : (
        <FormError code={error} />
      )}
      <ClientForm onSubmit={submit} className="flex flex-col gap-5">
        <TextField
          label={useBackup ? t('backupCode') : t('authenticatorCode')}
          name="code"
          dir="ltr"
          autoComplete="one-time-code"
          inputMode={useBackup ? 'text' : 'numeric'}
          maxLength={useBackup ? 32 : 6}
          required
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
          }}
        />
        <Checkbox
          label={t('trustDevice')}
          checked={trustDevice}
          onChange={(event) => {
            setTrustDevice(event.target.checked);
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            className="hl link px-2 py-1"
            onClick={() => {
              setUseBackup((current) => !current);
              setCode('');
            }}
          >
            {useBackup ? t('useAuthenticator') : t('useBackupCode')}
          </button>
          <Button type="submit" loading={pending}>
            {t('verifyAction')}
          </Button>
        </div>
      </ClientForm>
      <Link href={SIGN_IN_PATH[portal]} className="hl link self-start px-2 py-1">
        {t('backToSignIn')}
      </Link>
    </>
  );
}
