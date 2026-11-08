'use client';

import { Gem, ShoppingBag, Wallet } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { CountUp } from '@/components/motion/effects';
import { useState } from 'react';
import { Case, DataTable, Figure, StatTile, Td, Th } from '@/components/ui/content';
import { cn } from '@/lib/cn';
import { formatMoney, formatNumber } from '@/lib/format';
import { monthlySales, summary, topProducts, weeklySales } from '@/lib/sample-data';

type Range = 'weeks' | 'months';

const shortDate = (date: Date, locale: string, range: Range) =>
  new Intl.DateTimeFormat(locale === 'ur' ? 'ur-PK-u-nu-latn' : 'en-PK', {
    timeZone: 'Asia/Karachi',
    month: 'short',
    ...(range === 'weeks' ? { day: 'numeric' } : {}),
  }).format(date);

const compact = (value: number) =>
  value >= 1_000_000 ? `${String(value / 1_000_000)}M` : `${String(value / 1000)}K`;

/** Rounds up to a clean top for the axis: 1, 2 or 5 times a power of ten. */
function niceTop(max: number): number {
  const power = 10 ** Math.floor(Math.log10(max));
  const multiple = [1, 2, 5, 10].find((candidate) => candidate * power >= max) ?? 10;
  return multiple * power;
}

function ColumnChart({
  data,
  label,
}: {
  data: { label: string; value: number; display: string }[];
  label: string;
}) {
  const top = niceTop(Math.max(...data.map((entry) => entry.value)));
  const ticks = [top, top / 2, 0];
  return (
    <div role="group" aria-label={label} className="flex gap-3">
      <div aria-hidden className="t-small text-muted flex h-56 flex-col justify-between">
        {ticks.map((tick) => (
          <span key={tick} dir="ltr" className="figure">
            {tick === 0 ? '0' : compact(tick)}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="border-rule relative flex h-56 items-end justify-around gap-1 border-b">
          <span aria-hidden className="bg-rule absolute inset-x-0 top-0 h-px" />
          <span aria-hidden className="bg-rule absolute inset-x-0 top-1/2 h-px" />
          {data.map((entry) => (
            <div
              key={entry.label}
              // Tooltips add detail, while the same values remain in the table view.
              tabIndex={0}
              role="img"
              aria-label={`${entry.label}: ${entry.display}`}
              className="group hl relative z-10 flex h-full flex-1 items-end justify-center"
            >
              <span
                className="bar-grow bg-chart block w-6 rounded-t"
                style={{ height: `${String((entry.value / top) * 100)}%` }}
              />
              <span className="bg-band text-on-band t-small pointer-events-none absolute top-2 z-20 rounded-md px-2 py-1 whitespace-nowrap opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                {entry.display}
              </span>
            </div>
          ))}
        </div>
        <div aria-hidden className="t-small text-muted mt-1 flex justify-around gap-1">
          {data.map((entry) => (
            <span key={entry.label} className="flex-1 text-center">
              {entry.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ReportsView() {
  const t = useTranslations('dashboard');
  const locale = useLocale();
  const [range, setRange] = useState<Range>('weeks');
  const [asTable, setAsTable] = useState(false);

  const series = (range === 'weeks' ? weeklySales : monthlySales).map((entry) => ({
    label: shortDate(entry.start, locale, range),
    value: entry.total,
    display: formatMoney(entry.total, locale),
  }));
  const rangeTotal = series.reduce((sum, entry) => sum + entry.value, 0);
  const topMax = Math.max(...topProducts.map((entry) => entry.total));
  const ranges = [
    ['weeks', t('range30')],
    ['months', t('range5')],
  ] as const;

  return (
    <>
      <div>
        <h1 className="t-title">{t('navReports')}</h1>
        <p className="text-muted">{t('reportsLead')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <fieldset className="border-rule flex gap-1 rounded-full border p-1">
          <legend className="sr-only">{t('reportRange')}</legend>
          {ranges.map(([value, label]) => (
            <label
              key={value}
              className={cn(
                'hl outline-focus flex min-h-9 cursor-pointer items-center rounded-full px-4 has-focus-visible:outline-2',
                range === value && 'bg-sunken font-semibold',
              )}
            >
              <input
                type="radio"
                name="range"
                className="sr-only"
                checked={range === value}
                onChange={() => {
                  setRange(value);
                }}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <button
          type="button"
          aria-pressed={asTable}
          onClick={() => {
            setAsTable((current) => !current);
          }}
          className="hl link min-h-9 rounded-full px-4"
        >
          {asTable ? t('showChart') : t('showTable')}
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile
          label={t('statRevenue')}
          icon={Wallet}
          gem="gold"
          value={
            <Figure>
              <CountUp key={rangeTotal} value={rangeTotal} format="money" />
            </Figure>
          }
          note={range === 'weeks' ? t('range30') : t('range5')}
        />
        <StatTile
          label={t('statAverage')}
          icon={Gem}
          gem="amethyst"
          value={<Figure>{formatMoney(summary.average, locale)}</Figure>}
          note={t('statPeriodNote')}
        />
        <StatTile
          label={t('statOrders')}
          icon={ShoppingBag}
          gem="sapphire"
          value={<Figure>{formatNumber(summary.orders, locale)}</Figure>}
          note={t('statPeriodNote')}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="min-w-0">
          <h2 className="t-heading mb-3">{t('salesOverTime')}</h2>
          {asTable ? (
            <DataTable caption={t('salesOverTime')} scrollLabel={t('salesOverTime')}>
              <thead>
                <tr>
                  <Th>{t('colDate')}</Th>
                  <Th numeric>{t('colTotal')}</Th>
                </tr>
              </thead>
              <tbody>
                {series.map((entry) => (
                  <tr key={entry.label} className="data-row">
                    <Td>{entry.label}</Td>
                    <Td numeric>
                      <Figure>{entry.display}</Figure>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          ) : (
            <Case gem="amethyst" className="p-5">
              <div className="relative">
                <ColumnChart key={range} data={series} label={t('salesOverTime')} />
              </div>
            </Case>
          )}
        </section>

        <section className="min-w-0">
          <h2 className="t-heading mb-3">{t('topProducts')}</h2>
          <Case gem="emerald" className="p-5">
            <ul className="relative flex flex-col gap-3">
              {topProducts.map((entry) => (
                <li key={entry.name}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <span>{t(entry.name)}</span>
                    <Figure className="font-medium">{formatMoney(entry.total, locale)}</Figure>
                  </div>
                  <div aria-hidden className="bg-sunken mt-1 h-2 rounded-full">
                    <div
                      className="bg-chart h-2 rounded-full"
                      style={{ width: `${String((entry.total / topMax) * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </Case>
        </section>
      </div>
    </>
  );
}
