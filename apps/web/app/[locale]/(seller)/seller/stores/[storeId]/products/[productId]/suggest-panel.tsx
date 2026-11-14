'use client';

import {
  SUGGESTION_FIELDS,
  type ContentSuggestion,
  type ErrorCode,
  type SuggestionField,
} from '@zewarhub/contracts';
import { Check, Sparkles, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case } from '@/components/ui/content';
import { Checkbox } from '@/components/ui/field';
import { Alert } from '@/components/ui/feedback';
import { apiRequest } from '@/lib/api-client';

const POLL_MS = 1500;

/**
 * Drafts product text on request. A draft changes nothing by itself: "Use" puts one field into the
 * form, where the seller can change it, and the editor saves it like any typing. Publishing stays
 * a separate step.
 */
export function SuggestPanel({
  storeId,
  productId,
  onUse,
}: {
  storeId: string;
  productId: string;
  onUse: (field: SuggestionField, value: string) => void;
}) {
  const t = useTranslations('ai');
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<SuggestionField[]>(['titleEn', 'descriptionEn']);
  const [note, setNote] = useState('');
  const [current, setCurrent] = useState<ContentSuggestion | null>(null);
  const [used, setUsed] = useState<SuggestionField[]>([]);
  const ask = useApiAction();
  const decide = useApiAction();
  const base = `/v1/stores/${storeId}/ai/products/${productId}/suggestions`;

  useEffect(() => {
    if (current?.status !== 'PENDING') return;
    const timer = setTimeout(() => {
      apiRequest<ContentSuggestion | null>(`${base}/latest`)
        .then((latest) => {
          if (latest) setCurrent(latest);
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [current, base]);

  async function request() {
    const made = await ask.run(() =>
      apiRequest<ContentSuggestion>(base, {
        body: { fields, ...(note.trim() ? { note: note.trim() } : {}) },
      }),
    );
    if (made) {
      setCurrent(made);
      setUsed([]);
    }
  }

  async function finish(decision: 'ACCEPTED' | 'REJECTED') {
    if (!current) return;
    const done = await decide.run(() =>
      apiRequest<ContentSuggestion>(`${base}/${current.id}/decision`, { body: { decision } }),
    );
    if (done) setCurrent(done);
  }

  function use(field: SuggestionField) {
    const value = current?.suggestion?.[field];
    if (value === undefined || value === null) return;
    onUse(field, Array.isArray(value) ? value.join(', ') : value);
    setUsed((list) => [...list, field]);
  }

  const problem = (code: ErrorCode | null) =>
    code === 'AI_LIMIT_REACHED'
      ? t('limitReached')
      : code === 'AI_UNAVAILABLE'
        ? t('unavailable')
        : code
          ? t('failed')
          : null;
  const error = problem(ask.error) ?? problem(decide.error);

  if (!open) {
    return (
      <div className="flex justify-end">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setOpen(true);
          }}
        >
          <Sparkles aria-hidden className="size-4" />
          {t('suggestOpen')}
        </Button>
      </div>
    );
  }

  return (
    <Case gem="rose" className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="t-heading">{t('suggestTitle')}</h2>
          <p className="t-small text-muted">{t('suggestLead')}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
          }}
          className="hl rounded-full p-2"
          aria-label={t('close')}
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>

      <fieldset className="flex flex-wrap gap-x-6 gap-y-1">
        <legend className="mb-1 font-medium">{t('suggestFields')}</legend>
        {SUGGESTION_FIELDS.map((field) => (
          <Checkbox
            key={field}
            label={t(`field_${field}`)}
            checked={fields.includes(field)}
            onChange={(e) => {
              const on = e.target.checked;
              setFields((list) => (on ? [...list, field] : list.filter((f) => f !== field)));
            }}
          />
        ))}
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className="font-medium">{t('suggestNote')}</span>
        <input
          value={note}
          maxLength={300}
          onChange={(e) => {
            setNote(e.target.value);
          }}
          placeholder={t('suggestNotePlaceholder')}
          className="field border-rule bg-surface min-h-11 rounded-lg border px-3"
        />
      </label>
      <div>
        <Button
          onClick={() => void request()}
          loading={ask.pending || current?.status === 'PENDING'}
          disabled={fields.length === 0}
        >
          <Sparkles aria-hidden className="size-4" />
          {t('suggestCreate')}
        </Button>
      </div>
      {error ? <Alert tone="danger" title={error} /> : null}

      <div aria-live="polite">
        {current?.status === 'PENDING' ? (
          <p className="text-muted animate-pulse">{t('drafting')}</p>
        ) : null}
        {current?.status === 'FAILED' ? <p className="text-danger">{t('suggestFailed')}</p> : null}
        {current &&
        current.status !== 'PENDING' &&
        current.status !== 'FAILED' &&
        current.suggestion ? (
          <div className="flex flex-col gap-3">
            <ul className="flex flex-col gap-3">
              {current.fields.map((field) => {
                const value = current.suggestion?.[field];
                if (value === undefined || value === null) return null;
                const text = Array.isArray(value) ? value.join(', ') : value;
                const done = used.includes(field);
                return (
                  <li key={field} className="bg-sunken flex flex-col gap-2 rounded-xl p-3">
                    <span className="t-small text-muted">{t(`field_${field}`)}</span>
                    <p
                      className="whitespace-pre-wrap"
                      dir={field.endsWith('Ur') ? 'rtl' : 'ltr'}
                      lang={field.endsWith('Ur') ? 'ur' : 'en'}
                    >
                      {text}
                    </p>
                    <div>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={done || current.status !== 'READY'}
                        onClick={() => {
                          use(field);
                        }}
                      >
                        <Check aria-hidden className="size-4" />
                        {done ? t('used') : t('use')}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {current.status === 'READY' ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={() => void finish('ACCEPTED')}
                  disabled={used.length === 0}
                  loading={decide.pending}
                >
                  {t('suggestDone')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void finish('REJECTED')}
                  loading={decide.pending}
                >
                  {t('suggestDismiss')}
                </Button>
              </div>
            ) : (
              <p className="t-small text-muted">
                {current.status === 'ACCEPTED' ? t('suggestAccepted') : t('suggestRejected')}
              </p>
            )}
            <p className="t-small text-muted">{t('suggestCheck')}</p>
          </div>
        ) : null}
      </div>
    </Case>
  );
}
