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
import { MIN_PASSWORD_LENGTH } from '@/lib/auth-rules';
import { useSearchParams } from 'next/navigation';
import { safeNextPath } from '@/lib/api-client';
import { PORTAL_HOME, RETURN_KEY, SIGN_IN_PATH, type Portal } from '@/lib/portal';

export function SignUpForm({ portal }: { portal: Portal }) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const { pending, error, run } = useApiAction();
  const [fields, setFields] = useState({ name: '', email: '', password: '' });
  const [tooShort, setTooShort] = useState(false);
  const [sent, setSent] = useState(false);
  const given = useSearchParams().get('next');

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fields.password.length < MIN_PASSWORD_LENGTH) {
      setTooShort(true);
      return;
    }
    const result = await run(() =>
      // The callback tells the API which sign-in page the confirmation link returns to.
      apiRequest('/v1/auth/sign-up/email', {
        body: { ...fields, locale, callbackURL: `/${locale}${SIGN_IN_PATH[portal]}` },
      }),
    );
    if (result === undefined) return;
    // Kept until they sign in after confirming, so they return to the page they came from.
    if (given) {
      window.localStorage.setItem(RETURN_KEY, safeNextPath(given, locale, PORTAL_HOME[portal]));
    }
    setSent(true);
  }

  if (sent) {
    return (
      <div className="flex flex-col items-start gap-4">
        <MailCheck aria-hidden className="text-gold-text size-12" />
        <h1 className="t-title">{t('checkEmailTitle')}</h1>
        <p className="text-muted">{t('checkEmailBody', { email: fields.email })}</p>
      </div>
    );
  }

  const update = (key: keyof typeof fields) => (event: { target: { value: string } }) => {
    setFields((current) => ({ ...current, [key]: event.target.value }));
    if (key === 'password') setTooShort(false);
  };

  return (
    <>
      <div>
        <h1 className="t-title">
          {portal === 'seller' ? t('sellerSignUpTitle') : t('signUpTitle')}
        </h1>
        <p className="text-muted mt-1">
          {portal === 'seller' ? t('sellerSignUpLead') : t('signUpLead')}
        </p>
      </div>
      <FormError code={error} />
      <ClientForm onSubmit={submit} noValidate className="flex flex-col gap-5">
        <TextField
          label={t('name')}
          name="name"
          autoComplete="name"
          required
          value={fields.name}
          onChange={update('name')}
        />
        <TextField
          label={t('email')}
          type="email"
          name="email"
          dir="ltr"
          autoComplete="email"
          required
          value={fields.email}
          onChange={update('email')}
        />
        <TextField
          label={t('password')}
          type="password"
          name="password"
          dir="ltr"
          autoComplete="new-password"
          required
          hint={t('passwordHint')}
          error={tooShort ? t('passwordTooShort') : undefined}
          value={fields.password}
          onChange={update('password')}
        />
        <Button type="submit" loading={pending} className="self-end">
          {t('signUpAction')}
        </Button>
      </ClientForm>
      <p className="text-muted">
        {t('haveAccount')}{' '}
        <Link href={SIGN_IN_PATH[portal]} className="hl link px-1">
          {t('signInLink')}
        </Link>
      </p>
    </>
  );
}
