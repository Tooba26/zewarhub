'use client';

import type { PublicVariant } from '@zewarhub/contracts';
import { CircleCheck, Send } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { MOCK_TOKEN, Turnstile } from '@/components/ui/captcha';
import { Case } from '@/components/ui/content';
import { Checkbox, SelectField, TextareaField, TextField } from '@/components/ui/field';
import { Alert } from '@/components/ui/feedback';
import { apiRequest } from '@/lib/api-client';

/**
 * Ask the store a question. The store sees the message and the contact details given; nothing is
 * shown publicly. Rate-limited per address, behind the CAPTCHA.
 */
export function EnquiryForm({
  storeId,
  productId,
  variants,
  siteKey,
}: {
  storeId: string;
  productId: string;
  variants: PublicVariant[];
  siteKey: string | null;
}) {
  const t = useTranslations('storefront');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [variantId, setVariantId] = useState('');
  const [token, setToken] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const send = useApiAction();

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem(null);
    if (name.trim().length < 2 || message.trim().length < 10) {
      setProblem(t('enquiryIncomplete'));
      return;
    }
    if (!email.trim() && !phone.trim()) {
      setProblem(t('enquiryContact'));
      return;
    }
    if (!token) {
      setProblem(t('enquiryCaptcha'));
      return;
    }
    const done = await send.run(() =>
      apiRequest(`/v1/public/stores/${storeId}/products/${productId}/enquiries`, {
        body: {
          name: name.trim(),
          message: message.trim(),
          captcha: token,
          ...(email.trim() ? { email: email.trim() } : {}),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          ...(variantId ? { variantId } : {}),
        },
      }).then(() => true),
    );
    if (done) setSent(true);
    else setToken('');
  }

  if (sent) {
    return (
      <Case gem="jade" className="flex items-start gap-3">
        <CircleCheck aria-hidden className="text-success size-6 shrink-0" />
        <div>
          <p className="font-semibold">{t('enquirySent')}</p>
          <p className="t-small text-muted">{t('enquirySentBody')}</p>
        </div>
      </Case>
    );
  }

  const error =
    send.error === 'RATE_LIMITED'
      ? t('enquiryLimited')
      : send.error === 'CAPTCHA_FAILED'
        ? t('enquiryCaptcha')
        : send.error
          ? t('enquiryFailed')
          : problem;

  return (
    <Case gem="gold" className="flex flex-col gap-4">
      <div>
        <h2 className="t-heading">{t('enquiryTitle')}</h2>
        <p className="t-small text-muted">{t('enquiryLead')}</p>
      </div>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
        <TextField
          label={t('enquiryName')}
          value={name}
          maxLength={80}
          autoComplete="name"
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('enquiryEmail')}
            type="email"
            dir="ltr"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
            }}
          />
          <TextField
            label={t('enquiryPhone')}
            type="tel"
            dir="ltr"
            autoComplete="tel"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
            }}
          />
        </div>
        {variants.length > 1 ? (
          <SelectField
            label={t('enquiryVariant')}
            value={variantId}
            onChange={(e) => {
              setVariantId(e.target.value);
            }}
          >
            <option value="">{t('enquiryAnyVariant')}</option>
            {variants.map((v, i) => (
              <option key={v.id} value={v.id}>
                {[v.label, v.size].filter(Boolean).join(' · ') || t('variantN', { n: i + 1 })}
              </option>
            ))}
          </SelectField>
        ) : null}
        <TextareaField
          label={t('enquiryMessage')}
          value={message}
          maxLength={1000}
          rows={4}
          onChange={(e) => {
            setMessage(e.target.value);
          }}
        />
        {siteKey ? (
          <Turnstile siteKey={siteKey} onToken={setToken} />
        ) : (
          <Checkbox
            label={t('mockCaptcha')}
            checked={token === MOCK_TOKEN}
            onChange={(e) => {
              setToken(e.target.checked ? MOCK_TOKEN : '');
            }}
          />
        )}
        {error ? <Alert tone="danger" title={error} /> : null}
        <div>
          <Button type="submit" loading={send.pending}>
            <Send aria-hidden className="mirror-rtl size-4" />
            {t('enquirySend')}
          </Button>
        </div>
        <p className="t-small text-muted">{t('enquiryPrivacy')}</p>
      </form>
    </Case>
  );
}
