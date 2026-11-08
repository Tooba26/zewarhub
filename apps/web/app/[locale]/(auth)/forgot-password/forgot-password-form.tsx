'use client';

import { ClientForm } from '@/components/ui/client-form';
import { MailCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Link } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

export function ForgotPasswordForm() {
  const t = useTranslations('auth');
  const locale = useLocale();
  const { pending, error, run } = useApiAction();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await run(() =>
      apiRequest('/v1/auth/request-password-reset', {
        body: { email, redirectTo: `${window.location.origin}/${locale}/reset-password` },
      }),
    );
    if (result !== undefined) setSent(true);
  }

  if (sent) {
    // The same answer whether or not the address has an account, so it reveals nothing.
    return (
      <div className="flex flex-col items-start gap-4">
        <MailCheck aria-hidden className="text-gold-text size-12" />
        <h1 className="t-title">{t('checkEmailTitle')}</h1>
        <p className="text-muted">{t('resetSentBody')}</p>
      </div>
    );
  }

  return (
    <>
      <div>
        <h1 className="t-title">{t('forgotTitle')}</h1>
        <p className="text-muted mt-1">{t('forgotLead')}</p>
      </div>
      <FormError code={error} />
      <ClientForm onSubmit={submit} className="flex flex-col gap-5">
        <TextField
          label={t('email')}
          type="email"
          name="email"
          dir="ltr"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
        <Button type="submit" loading={pending} className="self-end">
          {t('sendResetLink')}
        </Button>
      </ClientForm>
      <Link href="/sign-in" className="hl link self-start px-2 py-1">
        {t('backToSignIn')}
      </Link>
    </>
  );
}
