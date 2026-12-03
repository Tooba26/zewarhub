'use client';

import { ClientForm } from '@/components/ui/client-form';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button, LinkButton } from '@/components/ui/button';
import { Alert } from '@/components/ui/feedback';
import { TextField } from '@/components/ui/field';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';
import { MIN_PASSWORD_LENGTH } from '@/lib/auth-rules';
import { SIGN_IN_PATH, parsePortal, withPortal } from '@/lib/portal';

export function ResetPasswordForm() {
  const t = useTranslations('auth');
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get('token');
  const portal = parsePortal(params.get('portal'));
  const { pending, error, run } = useApiAction();
  const [password, setPassword] = useState('');
  const [tooShort, setTooShort] = useState(false);

  if (!token) {
    return (
      <>
        <Alert tone="danger" title={t('resetLinkInvalid')} />
        <LinkButton href={withPortal('/forgot-password', portal)} className="self-start">
          {t('sendResetLink')}
        </LinkButton>
      </>
    );
  }

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) {
      setTooShort(true);
      return;
    }
    const result = await run(() =>
      apiRequest('/v1/auth/reset-password', { body: { token, newPassword: password } }),
    );
    if (result !== undefined) router.replace(`${SIGN_IN_PATH[portal]}?reset=1`);
  }

  return (
    <>
      <div>
        <h1 className="t-title">{t('resetTitle')}</h1>
        <p className="text-muted mt-1">{t('resetLead')}</p>
      </div>
      {error === 'BAD_REQUEST' ? (
        <Alert tone="danger" title={t('resetLinkInvalid')} />
      ) : (
        <FormError code={error} />
      )}
      <ClientForm onSubmit={submit} noValidate className="flex flex-col gap-5">
        <TextField
          label={t('newPassword')}
          type="password"
          name="password"
          dir="ltr"
          autoComplete="new-password"
          required
          hint={t('passwordHint')}
          error={tooShort ? t('passwordTooShort') : undefined}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setTooShort(false);
          }}
        />
        <Button type="submit" loading={pending} className="self-end">
          {t('resetAction')}
        </Button>
      </ClientForm>
    </>
  );
}
