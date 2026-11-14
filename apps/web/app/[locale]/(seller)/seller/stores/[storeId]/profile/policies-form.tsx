'use client';

import { MIN_POLICY_CHARS, type StorePolicies } from '@zewarhub/contracts';
import { Save } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case } from '@/components/ui/content';
import { TextareaField } from '@/components/ui/field';
import { Alert } from '@/components/ui/feedback';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

/** Returns and delivery terms customers will see. Both count towards the trust score. */
export function PoliciesForm({
  storeId,
  initial,
  editable,
}: {
  storeId: string;
  initial: StorePolicies | null;
  editable: boolean;
}) {
  const t = useTranslations('profile');
  const router = useRouter();
  const [form, setForm] = useState<StorePolicies>(
    initial ?? { returnsEn: '', returnsUr: null, deliveryEn: '', deliveryUr: null },
  );
  const [saved, setSaved] = useState(false);
  const save = useApiAction();
  const short = (text: string) => text.trim().length > 0 && text.trim().length < MIN_POLICY_CHARS;

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const done = await save.run(() =>
      apiRequest<StorePolicies>(`/v1/stores/${storeId}/policies`, { method: 'PUT', body: form }),
    );
    if (done) {
      setSaved(true);
      router.refresh();
    }
  }

  const field = (key: keyof StorePolicies, rtl = false) => ({
    value: form[key] ?? '',
    disabled: !editable,
    maxLength: 2000,
    rows: 4,
    dir: rtl ? ('rtl' as const) : ('ltr' as const),
    onChange: (e: { target: { value: string } }) => {
      const value = e.target.value;
      setForm((f) => ({ ...f, [key]: rtl && value.trim() === '' ? null : value }));
    },
  });

  return (
    <Case gem="rose" className="flex flex-col gap-4">
      <div>
        <h2 className="t-heading">{t('policiesTitle')}</h2>
        <p className="t-small text-muted">{t('policiesLead', { min: MIN_POLICY_CHARS })}</p>
      </div>
      <form onSubmit={(e) => void submit(e)} className="grid gap-4 lg:grid-cols-2" noValidate>
        <TextareaField
          label={t('returnsEn')}
          error={short(form.returnsEn) ? t('tooShort', { min: MIN_POLICY_CHARS }) : undefined}
          {...field('returnsEn')}
        />
        <TextareaField label={t('returnsUr')} lang="ur" {...field('returnsUr', true)} />
        <TextareaField
          label={t('deliveryEn')}
          error={short(form.deliveryEn) ? t('tooShort', { min: MIN_POLICY_CHARS }) : undefined}
          {...field('deliveryEn')}
        />
        <TextareaField label={t('deliveryUr')} lang="ur" {...field('deliveryUr', true)} />
        {editable ? (
          <div className="lg:col-span-2">
            <Button type="submit" loading={save.pending}>
              <Save aria-hidden className="size-4" />
              {t('save')}
            </Button>
          </div>
        ) : null}
      </form>
      {save.error ? <Alert tone="danger" title={t('failed')} /> : null}
      {saved ? <Alert tone="success" title={t('saved')} /> : null}
    </Case>
  );
}
