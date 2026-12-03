'use client';

import {
  MAX_ADDRESSES,
  PROVINCES,
  type AddressInput,
  type CustomerAddress,
} from '@zewarhub/contracts';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { ClientForm } from '@/components/ui/client-form';
import { Case } from '@/components/ui/content';
import { Badge, EmptyState } from '@/components/ui/feedback';
import { Checkbox, SelectField, TextField } from '@/components/ui/field';
import { apiRequest } from '@/lib/api-client';

type Draft = Required<{ [K in keyof AddressInput]: NonNullable<AddressInput[K]> }>;

const EMPTY: Draft = {
  label: '',
  recipientName: '',
  phone: '+92',
  line1: '',
  line2: '',
  city: '',
  province: 'PUNJAB',
  postalCode: '',
  isDefault: false,
};

const draftOf = (a: CustomerAddress): Draft => ({
  label: a.label,
  recipientName: a.recipientName,
  phone: a.phone,
  line1: a.line1,
  line2: a.line2 ?? '',
  city: a.city,
  province: a.province,
  postalCode: a.postalCode ?? '',
  isDefault: a.isDefault,
});

function AddressForm({
  initial,
  editingId,
  onSaved,
  onCancel,
}: {
  initial: Draft;
  editingId: string | null;
  onSaved: (list: CustomerAddress[]) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('account');
  const { pending, error, run } = useApiAction();
  const [draft, setDraft] = useState(initial);
  const set =
    (key: keyof Draft) =>
    (event: { target: { value: string } }): void => {
      setDraft((d) => ({ ...d, [key]: event.target.value }));
    };

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = await run(async () => {
      await apiRequest(editingId ? `/v1/me/addresses/${editingId}` : '/v1/me/addresses', {
        method: editingId ? 'PUT' : 'POST',
        body: draft,
      });
      return apiRequest<CustomerAddress[]>('/v1/me/addresses');
    });
    if (saved) onSaved(saved);
  }

  return (
    <Case gem="gold">
      <ClientForm onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <FormError code={error} />
        </div>
        <TextField
          label={t('label')}
          hint={t('labelHint')}
          required
          maxLength={40}
          value={draft.label}
          onChange={set('label')}
        />
        <TextField
          label={t('recipientName')}
          required
          maxLength={120}
          autoComplete="name"
          value={draft.recipientName}
          onChange={set('recipientName')}
        />
        <TextField
          label={t('phone')}
          hint={t('phoneHint')}
          required
          type="tel"
          dir="ltr"
          autoComplete="tel"
          value={draft.phone}
          onChange={set('phone')}
        />
        <TextField
          label={t('city')}
          required
          maxLength={80}
          autoComplete="address-level2"
          value={draft.city}
          onChange={set('city')}
        />
        <TextField
          label={t('line1')}
          required
          maxLength={200}
          autoComplete="address-line1"
          value={draft.line1}
          onChange={set('line1')}
        />
        <TextField
          label={t('line2')}
          maxLength={200}
          autoComplete="address-line2"
          value={draft.line2}
          onChange={set('line2')}
        />
        <SelectField label={t('province')} value={draft.province} onChange={set('province')}>
          {PROVINCES.map((p) => (
            <option key={p} value={p}>
              {t(`provinces.${p}`)}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('postalCode')}
          inputMode="numeric"
          maxLength={5}
          dir="ltr"
          autoComplete="postal-code"
          value={draft.postalCode}
          onChange={set('postalCode')}
        />
        <Checkbox
          className="sm:col-span-2"
          label={t('makeDefault')}
          checked={draft.isDefault}
          onChange={(e) => {
            setDraft((d) => ({ ...d, isDefault: e.target.checked }));
          }}
        />
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" loading={pending}>
            {t('save')}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            {t('cancel')}
          </Button>
        </div>
      </ClientForm>
    </Case>
  );
}

export function AddressBook({ initial }: { initial: CustomerAddress[] }) {
  const t = useTranslations('account');
  const [addresses, setAddresses] = useState(initial);
  /** 'new' for the add form, or the ID of the address being edited. */
  const [editing, setEditing] = useState<string | null>(null);
  const { pending, error, run } = useApiAction();

  async function remove(id: string) {
    if (!window.confirm(t('confirmRemoveAddress'))) return;
    const list = await run(async () => {
      await apiRequest(`/v1/me/addresses/${id}`, { method: 'DELETE' });
      return apiRequest<CustomerAddress[]>('/v1/me/addresses');
    });
    if (list) setAddresses(list);
  }

  const saved = (list: CustomerAddress[]) => {
    setAddresses(list);
    setEditing(null);
  };

  return (
    <div className="flex flex-col gap-5">
      <FormError code={error} />
      {editing === 'new' ? (
        <AddressForm
          initial={{ ...EMPTY, isDefault: addresses.length === 0 }}
          editingId={null}
          onSaved={saved}
          onCancel={() => {
            setEditing(null);
          }}
        />
      ) : addresses.length < MAX_ADDRESSES ? (
        <div>
          <Button
            onClick={() => {
              setEditing('new');
            }}
          >
            <Plus aria-hidden className="size-4" />
            {t('addAddress')}
          </Button>
        </div>
      ) : null}

      {addresses.length === 0 && editing !== 'new' ? (
        <EmptyState icon={MapPin} title={t('addressesEmpty')} body={t('addressesEmptyBody')} />
      ) : null}

      <ul className="grid gap-4 md:grid-cols-2">
        {addresses.map((a) =>
          editing === a.id ? (
            <li key={a.id} className="md:col-span-2">
              <AddressForm
                initial={draftOf(a)}
                editingId={a.id}
                onSaved={saved}
                onCancel={() => {
                  setEditing(null);
                }}
              />
            </li>
          ) : (
            <li key={a.id}>
              <Case
                gem={a.isDefault ? 'emerald' : undefined}
                className="flex h-full flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="t-heading">{a.label}</h2>
                  {a.isDefault ? <Badge tone="success">{t('default')}</Badge> : null}
                </div>
                <address className="flex-1 not-italic">
                  {a.recipientName}
                  <br />
                  {a.line1}
                  {a.line2 ? (
                    <>
                      <br />
                      {a.line2}
                    </>
                  ) : null}
                  <br />
                  {a.city}, {t(`provinces.${a.province}`)} {a.postalCode ?? ''}
                  <br />
                  <span dir="ltr">{a.phone}</span>
                </address>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditing(a.id);
                    }}
                  >
                    <Pencil aria-hidden className="size-4" />
                    {t('editAddress')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={pending}
                    onClick={() => void remove(a.id)}
                  >
                    <Trash2 aria-hidden className="size-4" />
                    {t('removeAddress')}
                  </Button>
                </div>
              </Case>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}
