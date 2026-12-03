'use client';

import { ClientForm } from '@/components/ui/client-form';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/feedback';
import { TextField } from '@/components/ui/field';
import { Link, useRouter } from '@/i18n/navigation';
import { apiRequest, safeNextPath } from '@/lib/api-client';
import {
  PORTAL_HOME,
  RETURN_KEY,
  SIGN_IN_PATH,
  SIGN_UP_PATH,
  withPortal,
  type Portal,
} from '@/lib/portal';

/** One form for both portals; `portal` picks the wording, links and where sign-in lands. */
export function SignInForm({ portal }: { portal: Portal }) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const given = params.get('next');
  const next = safeNextPath(given, locale, PORTAL_HOME[portal]);
  const seller = portal === 'seller';
  const { pending, error, run } = useApiAction();
  const resend = useApiAction();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resent, setResent] = useState(false);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await run(() =>
      apiRequest<{ twoFactorRedirect?: boolean }>('/v1/auth/sign-in/email', {
        body: { email, password },
      }),
    );
    if (!result) return;
    // A page kept from before the visitor created their account, if this link names none.
    const kept = window.localStorage.getItem(RETURN_KEY);
    window.localStorage.removeItem(RETURN_KEY);
    const target = given ? next : safeNextPath(kept, locale, PORTAL_HOME[portal]);
    if (result.twoFactorRedirect) {
      router.push(withPortal(`/two-factor?next=${encodeURIComponent(target)}`, portal));
      return;
    }
    // A full load, so every server-rendered part of the page sees the new session.
    window.location.assign(target);
  }

  async function resendVerification() {
    const done = await resend.run(() =>
      apiRequest('/v1/auth/send-verification-email', {
        body: { email, callbackURL: `/${locale}${SIGN_IN_PATH[portal]}` },
      }),
    );
    if (done !== undefined) setResent(true);
  }

  return (
    <>
      <div>
        <h1 className="t-title">{seller ? t('sellerSignInTitle') : t('signInTitle')}</h1>
        <p className="text-muted mt-1">{seller ? t('sellerSignInLead') : t('signInLead')}</p>
      </div>
      {params.get('verified') === '1' ? <Alert tone="success" title={t('verifiedNotice')} /> : null}
      {params.get('reset') === '1' ? <Alert tone="success" title={t('resetDoneNotice')} /> : null}
      <FormError code={error} />
      {error === 'EMAIL_NOT_VERIFIED' ? (
        resent ? (
          <Alert tone="info" title={t('verificationResent')} />
        ) : (
          <Button
            variant="secondary"
            loading={resend.pending}
            onClick={() => {
              void resendVerification();
            }}
          >
            {t('resendVerification')}
          </Button>
        )
      ) : null}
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
        <TextField
          label={t('password')}
          type="password"
          name="password"
          dir="ltr"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={withPortal('/forgot-password', portal)} className="hl link px-2 py-1">
            {t('forgotLink')}
          </Link>
          <Button type="submit" loading={pending}>
            {t('signInAction')}
          </Button>
        </div>
      </ClientForm>
      <p className="text-muted">
        {t('noAccount')}{' '}
        <Link
          href={
            given
              ? `${SIGN_UP_PATH[portal]}?next=${encodeURIComponent(next)}`
              : SIGN_UP_PATH[portal]
          }
          className="hl link px-1"
        >
          {t('signUpLink')}
        </Link>
      </p>
      <p className="text-muted">
        {seller ? t('customerLinkLead') : t('sellerLinkLead')}{' '}
        <Link href={SIGN_IN_PATH[seller ? 'customer' : 'seller']} className="hl link px-1">
          {seller ? t('customerSignInLink') : t('sellerSignInLink')}
        </Link>
      </p>
    </>
  );
}
