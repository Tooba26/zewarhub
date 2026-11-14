'use client';

import type { PricingRuleInput, VariantPricing } from '@zewarhub/contracts';
import { Calculator, Save } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case, Figure, GemChip } from '@/components/ui/content';
import { Checkbox, TextField } from '@/components/ui/field';
import { Alert, Badge, type Tone } from '@/components/ui/feedback';
import { apiRequest } from '@/lib/api-client';
import { formatDate, formatMoney } from '@/lib/format';

const STATUS_TONE: Record<string, Tone> = {
  APPLIED: 'success',
  FROZEN: 'warning',
  NO_RATE: 'warning',
  MISSING_DETAILS: 'warning',
};

const toPaisa = (text: string) => {
  const clean = text.replace(/,/g, '').trim();
  if (clean === '') return 0;
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : null;
};
const toText = (paisa: number) => (paisa === 0 ? '' : String(paisa / 100));

interface Draft {
  enabled: boolean;
  making: string;
  perGram: string;
  stones: string;
  markup: string;
}

const draftFrom = (rule: PricingRuleInput | null): Draft => ({
  enabled: rule?.enabled ?? false,
  making: toText(rule?.makingChargeMinor ?? 0),
  perGram: toText(rule?.makingPerGramMinor ?? 0),
  stones: toText(rule?.gemstoneValueMinor ?? 0),
  markup: rule ? String(rule.markupBps / 100) : '',
});

/**
 * Lets a fine-jewellery variant follow the metal rate (plan section 7). The server works out the
 * price, keeps every calculation, and freezes it when the rate is out of date.
 */
export function PricingPanel({
  storeId,
  productId,
  labels,
  editable,
  onPriced,
}: {
  storeId: string;
  productId: string;
  /** Names of the variants, by ID, as the editor shows them. */
  labels: Record<string, string>;
  editable: boolean;
  onPriced: (variantId: string, priceMinor: number) => void;
}) {
  const t = useTranslations('pricing');
  const locale = useLocale();
  const [rows, setRows] = useState<VariantPricing[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [invalid, setInvalid] = useState<string | null>(null);
  const load = useApiAction();
  const save = useApiAction();
  const base = `/v1/stores/${storeId}/pricing/products/${productId}`;
  const ids = Object.keys(labels).join(',');

  useEffect(() => {
    void load
      .run(() => apiRequest<VariantPricing[]>(base))
      .then((result) => {
        if (!result) return;
        setRows(result);
        setDrafts(Object.fromEntries(result.map((r) => [r.variantId, draftFrom(r.rule)])));
      });
    // Reload when the product's saved variants change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, ids]);

  async function submit(variantId: string) {
    const d = drafts[variantId];
    if (!d) return;
    const making = toPaisa(d.making);
    const perGram = toPaisa(d.perGram);
    const stones = toPaisa(d.stones);
    const markup = d.markup.trim() === '' ? 0 : Number(d.markup);
    if (making === null || perGram === null || stones === null || !(markup >= 0 && markup <= 100)) {
      setInvalid(variantId);
      return;
    }
    setInvalid(null);
    const result = await save.run(() =>
      apiRequest<VariantPricing[]>(`${base}/variants/${variantId}`, {
        method: 'PUT',
        body: {
          enabled: d.enabled,
          makingChargeMinor: making,
          makingPerGramMinor: perGram,
          gemstoneValueMinor: stones,
          markupBps: Math.round(markup * 100),
        },
      }),
    );
    if (!result) return;
    setRows(result);
    const priced = result.find((r) => r.variantId === variantId);
    if (priced?.rule?.enabled) onPriced(variantId, priced.priceMinor);
  }

  const money = (paisa: number) => formatMoney(paisa / 100, locale);

  return (
    <Case gem="gold" className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <GemChip icon={Calculator} />
        <div>
          <h2 className="t-heading">{t('title')}</h2>
          <p className="t-small text-muted">{t('lead')}</p>
        </div>
      </div>
      {load.error ? <Alert tone="danger" title={t('failed')} /> : null}
      {rows === null ? (
        <p className="text-muted">{t('loading')}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {rows.map((row) => {
            const d = drafts[row.variantId] ?? draftFrom(null);
            const set = (patch: Partial<Draft>) => {
              setDrafts((all) => ({ ...all, [row.variantId]: { ...d, ...patch } }));
            };
            const quote = row.rule?.enabled ? row.quote : null;
            return (
              <li key={row.variantId} className="bg-sunken flex flex-col gap-3 rounded-xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{labels[row.variantId] ?? t('variant')}</p>
                  <p>
                    <Figure className="font-semibold">{money(row.priceMinor)}</Figure>
                  </p>
                </div>
                <Checkbox
                  label={t('follow')}
                  checked={d.enabled}
                  disabled={!editable}
                  onChange={(e) => {
                    set({ enabled: e.target.checked });
                  }}
                />
                {d.enabled ? (
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <TextField
                      label={t('making')}
                      inputMode="decimal"
                      dir="ltr"
                      value={d.making}
                      disabled={!editable}
                      onChange={(e) => {
                        set({ making: e.target.value });
                      }}
                    />
                    <TextField
                      label={t('perGram')}
                      inputMode="decimal"
                      dir="ltr"
                      value={d.perGram}
                      disabled={!editable}
                      onChange={(e) => {
                        set({ perGram: e.target.value });
                      }}
                    />
                    <TextField
                      label={t('stones')}
                      inputMode="decimal"
                      dir="ltr"
                      value={d.stones}
                      disabled={!editable}
                      onChange={(e) => {
                        set({ stones: e.target.value });
                      }}
                    />
                    <TextField
                      label={t('markup')}
                      inputMode="decimal"
                      dir="ltr"
                      value={d.markup}
                      disabled={!editable}
                      onChange={(e) => {
                        set({ markup: e.target.value });
                      }}
                    />
                  </div>
                ) : null}
                {invalid === row.variantId ? <Alert tone="danger" title={t('invalid')} /> : null}
                {editable ? (
                  <div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void submit(row.variantId)}
                      loading={save.pending}
                    >
                      <Save aria-hidden className="size-4" />
                      {t('save')}
                    </Button>
                  </div>
                ) : null}
                {quote ? (
                  <div className="flex flex-col gap-2">
                    <div>
                      <Badge tone={STATUS_TONE[quote.status] ?? 'neutral'}>
                        {t(`status.${quote.status}`)}
                      </Badge>
                    </div>
                    {quote.breakdown ? (
                      <dl className="t-small grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                        <dt className="text-muted">
                          {t('metalLine', {
                            grams: (quote.breakdown.netWeightMg / 1000).toFixed(3),
                            fineness: quote.breakdown.fineness,
                            rate: money(quote.breakdown.ratePerGramMinor),
                          })}
                        </dt>
                        <dd className="text-end">
                          <Figure>{money(quote.breakdown.metalValueMinor)}</Figure>
                        </dd>
                        <dt className="text-muted">{t('makingLine')}</dt>
                        <dd className="text-end">
                          <Figure>{money(quote.breakdown.makingMinor)}</Figure>
                        </dd>
                        <dt className="text-muted">{t('stonesLine')}</dt>
                        <dd className="text-end">
                          <Figure>{money(quote.breakdown.gemstoneValueMinor)}</Figure>
                        </dd>
                        <dt className="text-muted">{t('markupLine')}</dt>
                        <dd className="text-end">
                          <Figure>{money(quote.breakdown.markupMinor)}</Figure>
                        </dd>
                        <dt className="font-medium">{t('totalLine')}</dt>
                        <dd className="text-end font-semibold">
                          <Figure>{money(quote.breakdown.totalMinor)}</Figure>
                        </dd>
                      </dl>
                    ) : null}
                    {quote.rate ? (
                      <p className="t-small text-muted">
                        {t('rateFrom', {
                          date: formatDate(new Date(quote.rate.effectiveAt), locale),
                        })}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {save.error ? <Alert tone="danger" title={t('failed')} /> : null}
      <p className="t-small text-muted">{t('note')}</p>
    </Case>
  );
}
