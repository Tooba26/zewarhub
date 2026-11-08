'use client';

import { ClientForm } from '@/components/ui/client-form';
import type { StoreType } from '@zewarhub/contracts';
import { useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { RadioGroup, TextField } from '@/components/ui/field';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

export function StartStoreForm() {
  const t = useTranslations('seller');
  const router = useRouter();
  const { pending, error, run } = useApiAction();
  const [name, setName] = useState('');
  const [storeType, setStoreType] = useState<StoreType>('FINE_JEWELLERY');

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const created = await run(() =>
      apiRequest<{ id: string }>('/v1/stores', { body: { name, storeType } }),
    );
    if (created) {
      setName('');
      router.refresh();
    }
  }

  return (
    <ClientForm
      onSubmit={submit}
      onChange={(event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;
        if (target.name === 'storeType') setStoreType(target.value as StoreType);
      }}
      className="flex w-full flex-col gap-4"
    >
      <FormError code={error} />
      <TextField
        label={t('storeName')}
        name="name"
        required
        minLength={2}
        maxLength={80}
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <RadioGroup
        legend={t('storeType')}
        name="storeType"
        defaultValue="FINE_JEWELLERY"
        options={[
          { value: 'FINE_JEWELLERY', label: t('types.FINE_JEWELLERY') },
          { value: 'ARTIFICIAL_JEWELLERY', label: t('types.ARTIFICIAL_JEWELLERY') },
          { value: 'HANDMADE_ART', label: t('types.HANDMADE_ART') },
        ]}
      />
      <Button type="submit" loading={pending} className="self-end">
        {t('startAction')}
      </Button>
    </ClientForm>
  );
}
