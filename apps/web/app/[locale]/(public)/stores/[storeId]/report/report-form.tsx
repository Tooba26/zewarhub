'use client';

import { REPORT_CATEGORIES, type ReportCategory } from '@zewarhub/contracts';
import { CircleCheck, Send } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { ClientForm } from '@/components/ui/client-form';
import { Case, GemChip } from '@/components/ui/content';
import { Alert } from '@/components/ui/feedback';
import { Checkbox, TextareaField, TextField } from '@/components/ui/field';
import { ApiError, apiRequest } from '@/lib/api-client';
import { cn } from '@/lib/cn';

/** The development stand-in for a CAPTCHA. The API refuses it in production. */
const MOCK_TOKEN = 'mock-pass';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, options: Record<string, unknown>) => string;
    };
  }
}

/** Cloudflare Turnstile, loaded only when a site key is configured. */
function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const locale = useLocale();
  useEffect(() => {
    const render = () => {
      if (box.current && window.turnstile && !box.current.hasChildNodes()) {
        window.turnstile.render(box.current, {
          sitekey: siteKey,
          language: locale,
          callback: onToken,
        });
      }
    };
    if (window.turnstile) {
      render();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
    script.async = true;
    script.addEventListener('load', render);
    document.head.append(script);
  }, [siteKey, locale, onToken]);
  return <div ref={box} />;
}

export function ReportForm({ storeId, siteKey }: { storeId: string; siteKey: string | null }) {
  const t = useTranslations('storePage');
  const admin = useTranslations('admin');
  const action = useApiAction();
  const [category, setCategory] = useState<ReportCategory | ''>('');
  const [details, setDetails] = useState('');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [errors, setErrors] = useState<{
    category?: boolean;
    details?: boolean;
    captcha?: boolean;
  }>({});
  const [sent, setSent] = useState(false);

  async function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = {
      ...(category ? {} : { category: true }),
      ...(details.trim().length >= 20 ? {} : { details: true }),
      ...(token ? {} : { captcha: true }),
    };
    setErrors(found);
    if (Object.keys(found).length) return;
    const done = await action.run(async () => {
      try {
        return await apiRequest(`/v1/public/stores/${storeId}/reports`, {
          body: {
            category,
            details: details.trim(),
            ...(email.trim() ? { reporterEmail: email.trim() } : {}),
            captcha: token,
          },
        });
      } catch (error) {
        if (error instanceof ApiError && error.code === 'CAPTCHA_FAILED') setToken('');
        throw error;
      }
    });
    if (done) setSent(true);
  }

  if (sent) {
    return (
      <div role="status">
        <Case gem="emerald" className="flex flex-col items-start gap-3">
          <GemChip icon={CircleCheck} />
          <h2 className="t-heading">{t('sentTitle')}</h2>
          <p className="text-muted">{t('sentBody')}</p>
        </Case>
      </div>
    );
  }

  return (
    <Case gem="ruby" className="flex flex-col gap-5">
      <ClientForm noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <fieldset aria-describedby={errors.category ? 'category-error' : undefined}>
          <legend className="mb-2 font-medium">{t('category')}</legend>
          <div className="flex flex-wrap gap-2">
            {REPORT_CATEGORIES.map((value) => (
              <label
                key={value}
                className={cn(
                  'hl border-rule inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 has-focus-visible:outline-2',
                  category === value && 'border-gold bg-gold/10 font-semibold',
                )}
              >
                <input
                  type="radio"
                  name="category"
                  value={value}
                  checked={category === value}
                  onChange={() => {
                    setCategory(value);
                    setErrors(({ category: _, ...rest }) => rest);
                  }}
                  className="accent-accent size-6 shrink-0"
                />
                {admin(`reportCategories.${value}`)}
              </label>
            ))}
          </div>
          {errors.category ? (
            <p id="category-error" className="t-small text-danger mt-2">
              {t('categoryRequired')}
            </p>
          ) : null}
        </fieldset>
        <TextareaField
          label={t('details')}
          hint={t('detailsHint')}
          name="details"
          rows={5}
          required
          value={details}
          error={errors.details ? t('detailsTooShort') : undefined}
          onChange={(event) => {
            setDetails(event.target.value);
            setErrors(({ details: _, ...rest }) => rest);
          }}
        />
        <TextField
          label={t('email')}
          hint={t('emailHint')}
          name="email"
          type="email"
          dir="ltr"
          autoComplete="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
        <div>
          {siteKey ? (
            <Turnstile siteKey={siteKey} onToken={setToken} />
          ) : (
            <Checkbox
              label={t('mockCaptcha')}
              name="captcha"
              checked={token === MOCK_TOKEN}
              aria-invalid={errors.captcha ? true : undefined}
              onChange={(event) => {
                setToken(event.target.checked ? MOCK_TOKEN : '');
                setErrors(({ captcha: _, ...rest }) => rest);
              }}
            />
          )}
          {errors.captcha ? <p className="t-small text-danger">{t('captchaRequired')}</p> : null}
        </div>
        {action.error === 'CAPTCHA_FAILED' ? (
          <div role="alert">
            <Alert tone="danger" title={t('captchaFailed')} />
          </div>
        ) : (
          <FormError code={action.error} />
        )}
        <p className="t-small text-muted">{t('privacy')}</p>
        <div>
          <Button type="submit" loading={action.pending}>
            <Send aria-hidden className="mirror-rtl size-4" />
            {t('send')}
          </Button>
        </div>
      </ClientForm>
    </Case>
  );
}
