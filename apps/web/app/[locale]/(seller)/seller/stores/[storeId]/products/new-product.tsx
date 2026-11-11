'use client';

import type { Product, StoreType } from '@zewarhub/contracts';
import { CircleCheck, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type SyntheticEvent } from 'react';
import { useApiAction } from '@/components/auth/use-api-action';
import { JewelArt } from '@/components/brand/brand';
import { Button } from '@/components/ui/button';
import { ClientForm } from '@/components/ui/client-form';
import { TextField } from '@/components/ui/field';
import { Alert } from '@/components/ui/feedback';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';
import { TYPE_ART } from '@/lib/catalog';
import { cn } from '@/lib/cn';

/** Two questions only: what kind of piece, and what it is called. Everything else is in the editor. */
export function NewProduct({ storeId, types }: { storeId: string; types: StoreType[] }) {
  const t = useTranslations('catalog');
  const common = useTranslations('common');
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [type, setType] = useState<StoreType | null>(
    types.length === 1 ? (types[0] ?? null) : null,
  );
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<{ type?: string; name?: string }>({});
  const action = useApiAction();

  async function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: typeof errors = {};
    if (!type) next.type = t('chooseType');
    if (name.trim().length < 2) next.name = t('nameTooShort');
    setErrors(next);
    if (!type || next.name) return;
    const product = await action.run(() =>
      apiRequest<Product>(`/v1/stores/${storeId}/products`, {
        body: { productType: type, titleEn: name.trim() },
      }),
    );
    if (product) router.push(`/seller/stores/${storeId}/products/${product.id}`);
  }

  return (
    <>
      <Button
        onClick={() => {
          dialog.current?.showModal();
        }}
      >
        <Plus aria-hidden className="size-4" />
        {t('newProduct')}
      </Button>
      <dialog ref={dialog} className="sheet" aria-labelledby={titleId}>
        <ClientForm noValidate onSubmit={onSubmit} className="flex flex-col gap-5 p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id={titleId} className="t-heading">
                {t('newProduct')}
              </h2>
              <p className="t-small text-muted">{t('newLead')}</p>
            </div>
            <button
              type="button"
              aria-label={common('close')}
              onClick={() => dialog.current?.close()}
              className="hl flex size-11 shrink-0 items-center justify-center"
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
          <fieldset aria-describedby={errors.type ? `${titleId}-type` : undefined}>
            <legend className="mb-2 font-medium">{t('whatType')}</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {types.map((option) => {
                const checked = type === option;
                return (
                  <label
                    key={option}
                    className={cn(
                      'case case-sheen flex cursor-pointer flex-col p-0 has-focus-visible:outline-2 has-focus-visible:outline-offset-2',
                      checked && 'border-accent border-2',
                    )}
                  >
                    <input
                      type="radio"
                      name="productType"
                      value={option}
                      checked={checked}
                      onChange={() => {
                        setType(option);
                      }}
                      className="sr-only"
                    />
                    <span className="velvet flex justify-center p-3">
                      <JewelArt kind={TYPE_ART[option]} className="max-w-14" />
                    </span>
                    <span className="flex items-center justify-between gap-2 p-3 font-medium">
                      {t(`types.${option}`)}
                      {checked ? (
                        <CircleCheck aria-hidden className="text-accent size-5 shrink-0" />
                      ) : null}
                    </span>
                  </label>
                );
              })}
            </div>
            {errors.type ? (
              <p id={`${titleId}-type`} className="t-small text-danger mt-2">
                {errors.type}
              </p>
            ) : null}
          </fieldset>
          <TextField
            label={t('fields.titleEn')}
            hint={t('hints.titleEn')}
            value={name}
            required
            maxLength={140}
            error={errors.name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
          {action.error ? <Alert tone="danger" title={t('createFailed')} /> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>
              {t('cancel')}
            </Button>
            <Button type="submit" loading={action.pending}>
              {t('startDraft')}
            </Button>
          </div>
        </ClientForm>
      </dialog>
    </>
  );
}
