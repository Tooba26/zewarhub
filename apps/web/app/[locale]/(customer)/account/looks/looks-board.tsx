'use client';

import { MAX_LOOK_ITEMS, type SavedLook, type SavedProduct } from '@zewarhub/contracts';
import { Plus, Shirt, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { ProductCard } from '@/components/public/product-card';
import { Button } from '@/components/ui/button';
import { ClientForm } from '@/components/ui/client-form';
import { Case } from '@/components/ui/content';
import { EmptyState } from '@/components/ui/feedback';
import { Checkbox, TextareaField, TextField } from '@/components/ui/field';
import { apiRequest } from '@/lib/api-client';

const titleOf = (item: SavedProduct, locale: string) =>
  (locale === 'ur' ? item.product?.titleUr : null) ?? item.product?.titleEn ?? '';

function NewLook({
  saved,
  onSaved,
  onCancel,
}: {
  saved: SavedProduct[];
  onSaved: (looks: SavedLook[]) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('account');
  const locale = useLocale();
  const { pending, error, run } = useApiAction();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const items = saved
      .filter((s) => chosen.includes(s.productId))
      .map((s) => ({ storeId: s.storeId, productId: s.productId }));
    const looks = await run(async () => {
      await apiRequest('/v1/me/looks', { body: { name, note, items } });
      return apiRequest<SavedLook[]>('/v1/me/looks');
    });
    if (looks) onSaved(looks);
  }

  return (
    <Case gem="rose">
      <ClientForm onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormError code={error} />
        <TextField
          label={t('lookName')}
          hint={t('lookNameHint')}
          required
          maxLength={80}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <TextareaField
          label={t('lookNote')}
          maxLength={500}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
        <fieldset className="flex flex-col gap-1">
          <legend className="font-medium">{t('lookPieces')}</legend>
          <p className="t-small text-muted">{t('lookPiecesHint')}</p>
          {saved.map((s) => (
            <Checkbox
              key={s.productId}
              label={`${titleOf(s, locale)}${s.storeName ? ` · ${s.storeName}` : ''}`}
              checked={chosen.includes(s.productId)}
              disabled={!chosen.includes(s.productId) && chosen.length >= MAX_LOOK_ITEMS}
              onChange={(e) => {
                const on = e.target.checked;
                setChosen((list) =>
                  on ? [...list, s.productId] : list.filter((id) => id !== s.productId),
                );
              }}
            />
          ))}
        </fieldset>
        <div className="flex gap-2">
          <Button type="submit" loading={pending}>
            {t('createLook')}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            {t('cancel')}
          </Button>
        </div>
      </ClientForm>
    </Case>
  );
}

export function LooksBoard({ initial, saved }: { initial: SavedLook[]; saved: SavedProduct[] }) {
  const t = useTranslations('account');
  const front = useTranslations('storefront');
  const locale = useLocale();
  const [looks, setLooks] = useState(initial);
  const [creating, setCreating] = useState(false);
  const { pending, error, run } = useApiAction();

  async function remove(id: string) {
    const done = await run(() =>
      apiRequest(`/v1/me/looks/${id}`, { method: 'DELETE' }).then(() => true),
    );
    if (done) setLooks((list) => list.filter((l) => l.id !== id));
  }

  return (
    <div className="flex flex-col gap-5">
      <FormError code={error} />
      {creating ? (
        <NewLook
          saved={saved}
          onSaved={(list) => {
            setLooks(list);
            setCreating(false);
          }}
          onCancel={() => {
            setCreating(false);
          }}
        />
      ) : saved.length > 0 ? (
        <div>
          <Button
            onClick={() => {
              setCreating(true);
            }}
          >
            <Plus aria-hidden className="size-4" />
            {t('newLook')}
          </Button>
        </div>
      ) : null}

      {looks.length === 0 ? (
        <EmptyState icon={Shirt} title={t('looksEmpty')} body={t('looksEmptyBody')} />
      ) : (
        <ul className="flex flex-col gap-5">
          {looks.map((look) => (
            <li key={look.id}>
              <Case gem="gold" className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="t-heading">{look.name}</h2>
                    <p className="t-small text-muted">
                      {t('pieces', { count: look.items.length })}
                    </p>
                    {look.note ? <p className="mt-1 whitespace-pre-wrap">{look.note}</p> : null}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={pending}
                    onClick={() => void remove(look.id)}
                  >
                    <Trash2 aria-hidden className="size-4" />
                    {t('removeLook')}
                  </Button>
                </div>
                <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
                  {look.items.map((item) => (
                    <li key={item.productId}>
                      {item.product ? (
                        <ProductCard
                          storeId={item.storeId}
                          product={item.product}
                          locale={locale}
                          fromLabel={front('from')}
                        />
                      ) : (
                        <div className="case text-muted flex aspect-square items-center justify-center p-3 text-center">
                          {t('offSale')}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </Case>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
