'use client';

import {
  MOVEMENT_REASONS,
  REASON_DIRECTION,
  type MovementReason,
  type Product,
  type Stock,
  type StockMovement,
} from '@zewarhub/contracts';
import { PackagePlus, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ClientForm } from '@/components/ui/client-form';
import { DataTable, Figure, Td, Th } from '@/components/ui/content';
import { SelectField, TextField } from '@/components/ui/field';
import { Alert, Badge } from '@/components/ui/feedback';
import { ApiError, apiRequest } from '@/lib/api-client';
import { formatDate, formatNumber } from '@/lib/format';

type OnChange = (variantId: string, stock: Stock, movement?: StockMovement) => void;

export function StockPanel({
  storeId,
  product,
  history,
  canStock,
  onChange,
}: {
  storeId: string;
  product: Product;
  history: StockMovement[];
  canStock: boolean;
  onChange: OnChange;
}) {
  const t = useTranslations('catalog');
  const locale = useLocale();
  const nameOf = new Map(
    product.variants.map((v, i) => [
      v.id,
      [v.label, v.sku].filter(Boolean).join(' · ') || t('variantN', { n: i + 1 }),
    ]),
  );

  return (
    <div className="flex flex-col gap-5">
      <ul className="grid gap-4 lg:grid-cols-2">
        {product.variants.map((variant, index) => (
          <li key={variant.id}>
            <VariantStock
              storeId={storeId}
              name={nameOf.get(variant.id) ?? t('variantN', { n: index + 1 })}
              variantId={variant.id}
              stock={variant.stock}
              canStock={canStock}
              onChange={onChange}
            />
          </li>
        ))}
      </ul>

      <section className="flex flex-col gap-2">
        <h3 className="font-semibold">{t('historyTitle')}</h3>
        {history.length === 0 ? (
          <p className="t-small text-muted">{t('historyEmpty')}</p>
        ) : (
          <DataTable caption={t('historyCaption')} scrollLabel={t('historyScroll')}>
            <thead>
              <tr>
                <Th>{t('history.when')}</Th>
                <Th>{t('history.variant')}</Th>
                <Th numeric>{t('history.change')}</Th>
                <Th>{t('history.reason')}</Th>
                <Th numeric>{t('history.after')}</Th>
                <Th>{t('history.by')}</Th>
              </tr>
            </thead>
            <tbody>
              {history.map((m) => (
                <tr key={m.id} className="data-row">
                  <Td>{formatDate(new Date(m.createdAt), locale)}</Td>
                  <Td>{nameOf.get(m.variantId) ?? '—'}</Td>
                  <Td numeric>
                    <Figure className={m.delta > 0 ? 'text-success' : 'text-danger'}>
                      {m.delta > 0 ? `+${String(m.delta)}` : String(m.delta)}
                    </Figure>
                  </Td>
                  <Td>
                    {t(`reasons.${m.reason}`)}
                    {m.note ? <span className="text-muted"> · {m.note}</span> : null}
                  </Td>
                  <Td numeric>
                    <Figure>{formatNumber(m.onHandAfter, locale)}</Figure>
                  </Td>
                  <Td>{m.actorName}</Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>
    </div>
  );
}

function VariantStock({
  storeId,
  name,
  variantId,
  stock,
  canStock,
  onChange,
}: {
  storeId: string;
  name: string;
  variantId: string;
  stock: Stock;
  canStock: boolean;
  onChange: OnChange;
}) {
  const t = useTranslations('catalog');
  const locale = useLocale();
  const [reason, setReason] = useState<MovementReason>('RECEIVED');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [threshold, setThreshold] = useState(
    stock.lowThreshold === null ? '' : String(stock.lowThreshold),
  );
  const [busy, setBusy] = useState<'move' | 'threshold' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const direction = REASON_DIRECTION[reason];

  async function record(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(null);
    const text = quantity.trim();
    const pattern = direction === 'either' ? /^[+-]?\d{1,6}$/ : /^\d{1,6}$/;
    if (!pattern.test(text) || Number(text) === 0) {
      setError(direction === 'either' ? t('errors.adjustment') : t('errors.quantity'));
      return;
    }
    const amount = Number(text);
    const delta = direction === 'out' ? -amount : amount;
    setBusy('move');
    setError(null);
    try {
      const result = await apiRequest<{ stock: Stock; movement: StockMovement }>(
        `/v1/stores/${storeId}/variants/${variantId}/stock-movements`,
        { body: { delta, reason, note: note.trim() === '' ? null : note.trim() } },
      );
      onChange(variantId, result.stock, result.movement);
      setQuantity('');
      setNote('');
      setSaved(t('recorded'));
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.code === 'STOCK_INSUFFICIENT'
          ? t('errors.notEnough', { count: stock.onHand })
          : t('errors.stockFailed'),
      );
    } finally {
      setBusy(null);
    }
  }

  async function saveThreshold() {
    setSaved(null);
    const text = threshold.trim();
    if (text !== '' && !/^\d{1,6}$/.test(text)) {
      setError(t('errors.threshold'));
      return;
    }
    setBusy('threshold');
    setError(null);
    try {
      const next = await apiRequest<Stock>(
        `/v1/stores/${storeId}/variants/${variantId}/low-threshold`,
        {
          method: 'PUT',
          body: { lowThreshold: text === '' ? null : Number(text) },
        },
      );
      onChange(variantId, next);
      setSaved(t('thresholdSaved'));
    } catch {
      setError(t('errors.stockFailed'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-label={name} className="bg-sunken flex flex-col gap-4 rounded-2xl p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{name}</h3>
          <p className="t-small text-muted">{t('onHand')}</p>
          <Figure className="t-title leading-none">{formatNumber(stock.onHand, locale)}</Figure>
        </div>
        {stock.low ? (
          <Badge tone="warning" icon={TriangleAlert}>
            {t('lowBadge')}
          </Badge>
        ) : null}
      </div>

      {canStock ? (
        <>
          <ClientForm noValidate onSubmit={record} className="grid items-end gap-3 sm:grid-cols-2">
            <SelectField
              label={t('fields.reason')}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value as MovementReason);
              }}
            >
              {MOVEMENT_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`reasons.${r}`)}
                </option>
              ))}
            </SelectField>
            <TextField
              label={direction === 'either' ? t('fields.adjustBy') : t('fields.quantity')}
              hint={direction === 'either' ? t('hints.adjustBy') : undefined}
              value={quantity}
              inputMode="numeric"
              dir="ltr"
              onChange={(event) => {
                setQuantity(event.target.value);
              }}
            />
            <TextField
              label={t('fields.note')}
              value={note}
              maxLength={200}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
            <Button type="submit" loading={busy === 'move'} disabled={busy !== null}>
              <PackagePlus aria-hidden className="size-4" />
              {t('recordStock')}
            </Button>
          </ClientForm>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-40 flex-1">
              <TextField
                label={t('fields.lowThreshold')}
                hint={t('hints.lowThreshold')}
                value={threshold}
                inputMode="numeric"
                dir="ltr"
                onChange={(event) => {
                  setThreshold(event.target.value);
                }}
              />
            </div>
            <Button
              variant="secondary"
              loading={busy === 'threshold'}
              disabled={busy !== null}
              onClick={() => void saveThreshold()}
            >
              {t('saveThreshold')}
            </Button>
          </div>
        </>
      ) : (
        <p className="t-small text-muted">{t('stockReadOnly')}</p>
      )}
      {error ? <Alert tone="danger" title={error} /> : null}
      {saved ? (
        <p role="status" className="t-small text-success">
          {saved}
        </p>
      ) : null}
    </section>
  );
}
