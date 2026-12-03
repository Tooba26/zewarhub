'use client';

import { useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { ClientForm } from '@/components/ui/client-form';
import { SelectField, TextField } from '@/components/ui/field';
import { usePathname, useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

export function ProfileForm({ name, locale }: { name: string; locale: 'en' | 'ur' }) {
  const t = useTranslations('account');
  const router = useRouter();
  const pathname = usePathname();
  const { pending, error, run } = useApiAction();
  const [fields, setFields] = useState({ name, locale });
  const [saved, setSaved] = useState(false);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const result = await run(() => apiRequest('/v1/me', { method: 'PATCH', body: fields }));
    if (result === undefined) return;
    setSaved(true);
    // Show the pages in the language just chosen.
    if (fields.locale !== locale) router.replace(pathname, { locale: fields.locale });
    else router.refresh();
  }

  return (
    <ClientForm onSubmit={submit} noValidate className="flex flex-col gap-4">
      <FormError code={error} />
      <TextField
        label={t('name')}
        name="name"
        required
        maxLength={120}
        autoComplete="name"
        value={fields.name}
        onChange={(e) => {
          setFields((f) => ({ ...f, name: e.target.value }));
        }}
      />
      <SelectField
        label={t('language')}
        name="locale"
        value={fields.locale}
        onChange={(e) => {
          setFields((f) => ({ ...f, locale: e.target.value === 'ur' ? 'ur' : 'en' }));
        }}
      >
        <option value="en">{t('languageEn')}</option>
        <option value="ur">{t('languageUr')}</option>
      </SelectField>
      <div className="flex items-center gap-3">
        <Button type="submit" loading={pending}>
          {t('save')}
        </Button>
        {saved ? (
          <p role="status" className="text-muted">
            {t('saved')}
          </p>
        ) : null}
      </div>
    </ClientForm>
  );
}
