'use client';

import type { AnalyticsPoint, Granularity } from '@zewarhub/contracts';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Case, DataTable, Figure, Td, Th } from '@/components/ui/content';
import { bucketLabel, compactMoney, niceTop } from '@/lib/analytics';
import { cn } from '@/lib/cn';
import { formatMoney, formatNumber } from '@/lib/format';
import { rupees } from '@/lib/analytics';

type Metric = 'revenue' | 'orders';

/** Bars that can still each take a keyboard stop; longer ranges use the table view instead. */
const FOCUSABLE_BARS = 31;
/** Date labels under the axis, at most; the rest are in the tooltip and the table. */
const AXIS_LABELS = 6;

/**
 * One measure over time as columns from a single baseline. Days with more refunds than sales go
 * below the line, in the same colour: position says the sign. Revenue and orders are separate
 * charts because they do not share a scale. Time runs left to right in both languages, like the
 * PDF report.
 */
export function TrendChart({
  title,
  metric,
  series,
  granularity,
}: {
  title: string;
  metric: Metric;
  series: AnalyticsPoint[];
  granularity: Granularity;
}) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  const [asTable, setAsTable] = useState(false);

  const points = series.map((p) => {
    const value = metric === 'revenue' ? p.revenueMinor : p.orders;
    return {
      key: p.start,
      label: bucketLabel(p.start, granularity, locale),
      value,
      display:
        metric === 'revenue' ? formatMoney(rupees(value), locale) : formatNumber(value, locale),
    };
  });
  const top = niceTop(Math.max(0, ...points.map((p) => p.value)));
  // Below the line the scale stops at the lowest day, so a small negative day keeps the chart
  // mostly above the line; it gets no tick label of its own.
  const bottom = Math.max(0, ...points.map((p) => -p.value));
  const span = top + bottom || 1;
  const zero = (bottom / span) * 100;
  const axis = (v: number) =>
    metric === 'revenue' ? compactMoney(v, locale) : formatNumber(v, locale);
  const ticks = [top, ...(top > 0 ? [top / 2] : []), 0];
  const step = Math.max(1, Math.ceil(points.length / AXIS_LABELS));
  const focusable = points.length <= FOCUSABLE_BARS;

  return (
    <section className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="t-heading">{title}</h2>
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
      {asTable ? (
        <DataTable caption={title} scrollLabel={title}>
          <thead>
            <tr>
              <Th>{granularity === 'day' ? t('colDay') : t(`col_${granularity}`)}</Th>
              <Th numeric>{metric === 'revenue' ? t('kpiRevenue') : t('kpiOrders')}</Th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.key} className="data-row">
                <Td>{p.label}</Td>
                <Td numeric>
                  <Figure>{p.display}</Figure>
                </Td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : (
        <Case gem={metric === 'revenue' ? 'gold' : 'jade'} className="p-5">
          <div dir="ltr" role="group" aria-label={title} className="relative flex gap-3">
            <div
              aria-hidden
              className="t-small text-muted figure relative h-56 w-14 shrink-0 text-end"
            >
              {ticks.map((tick) => (
                <span
                  key={tick}
                  className="absolute end-0 -translate-y-1/2"
                  style={{ top: `${String(((top - tick) / span) * 100)}%` }}
                >
                  {axis(tick)}
                </span>
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <div className="relative flex h-56 items-stretch">
                {ticks.map((tick) => (
                  <span
                    key={tick}
                    aria-hidden
                    className={cn(
                      'absolute inset-x-0 h-px',
                      tick === 0 ? 'bg-muted/50' : 'bg-rule',
                    )}
                    style={{ top: `${String(((top - tick) / span) * 100)}%` }}
                  />
                ))}
                {points.map((p) => {
                  const height = (Math.abs(p.value) / span) * 100;
                  return (
                    <div
                      key={p.key}
                      tabIndex={focusable ? 0 : undefined}
                      role="img"
                      aria-label={`${p.label}: ${p.display}`}
                      className="group hl relative z-10 flex-1 px-px"
                    >
                      {p.value !== 0 ? (
                        <span
                          className={cn(
                            'bar-grow bg-chart absolute start-1/2 block w-[min(24px,80%)] -translate-x-1/2',
                            p.value > 0 ? 'rounded-t' : 'rounded-b',
                          )}
                          style={
                            p.value > 0
                              ? { bottom: `${String(zero)}%`, height: `${String(height)}%` }
                              : { top: `${String(100 - zero)}%`, height: `${String(height)}%` }
                          }
                        />
                      ) : null}
                      <span className="bg-band text-on-band t-small pointer-events-none absolute start-1/2 top-1 z-20 -translate-x-1/2 rounded-md px-2 py-1 whitespace-nowrap opacity-0 shadow group-hover:opacity-100 group-focus-visible:opacity-100">
                        {p.label} · <bdi>{p.display}</bdi>
                      </span>
                    </div>
                  );
                })}
              </div>
              <div aria-hidden className="t-small text-muted mt-1 flex">
                {points.map((p, i) => (
                  <span key={p.key} className="relative flex-1">
                    {i % step === 0 ? (
                      // Phones show every other date, so the labels never run together.
                      <span
                        className={cn(
                          'absolute start-0 whitespace-nowrap',
                          i % (step * 2) !== 0 && 'hidden sm:inline',
                        )}
                      >
                        {p.label}
                      </span>
                    ) : null}
                  </span>
                ))}
              </div>
              <div className="h-4" />
            </div>
          </div>
        </Case>
      )}
    </section>
  );
}
