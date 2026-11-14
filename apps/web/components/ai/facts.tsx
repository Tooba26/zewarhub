'use client';

import type { AssistantMessage, Fact } from '@zewarhub/contracts';
import { ShieldAlert, ShieldCheck, TrendingUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Figure } from '@/components/ui/content';
import { Badge } from '@/components/ui/feedback';
import { formatDay, rupees } from '@/lib/analytics';
import { formatMoney, formatNumber } from '@/lib/format';

/** At most this many rows of a looked-up list are shown under an answer. */
const ROWS = 8;

function MiniTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: { label: string; numeric?: boolean }[];
  rows: (string | number)[][];
}) {
  return (
    <div
      className="border-rule overflow-x-auto rounded-xl border"
      role="region"
      aria-label={caption}
      tabIndex={0}
    >
      <table className="t-small w-full border-collapse">
        <caption className="text-muted px-3 py-1.5 text-start">{caption}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th
                key={h.label}
                scope="col"
                className={`bg-sunken px-3 py-1.5 font-semibold whitespace-nowrap ${h.numeric ? 'text-end' : 'text-start'}`}
              >
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, ROWS).map((row, i) => (
            <tr key={i} className="border-rule border-t">
              {row.map((cell, j) => (
                <td
                  key={j}
                  className={`px-3 py-1.5 ${head[j]?.numeric ? 'text-end' : 'text-start'} ${head[j]?.numeric ? '' : 'max-w-[16rem] truncate'}`}
                >
                  {head[j]?.numeric ? <Figure>{String(cell)}</Figure> : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One looked-up result, as a small table. Text in it comes from the store's own data. */
export function FactView({ fact }: { fact: Fact }) {
  const t = useTranslations('ai');
  const locale = useLocale();
  const money = (minor: number) => formatMoney(rupees(minor), locale);
  const n = (v: number) => formatNumber(v, locale);
  const period = (from: string, to: string) =>
    `${formatDay(from, locale)} – ${formatDay(to, locale)}`;
  const demo = 'dataSource' in fact && fact.dataSource === 'SEED';

  const body = (() => {
    switch (fact.kind) {
      case 'summary':
        return (
          <MiniTable
            caption={`${t('factSummary')} · ${period(fact.from, fact.to)}`}
            head={[
              { label: t('colFigure') },
              { label: t('colThisPeriod'), numeric: true },
              { label: t('colBefore'), numeric: true },
            ]}
            rows={[
              [
                t('kpiRevenue'),
                money(fact.kpis.revenueMinor),
                money(fact.previousKpis.revenueMinor),
              ],
              [t('kpiOrders'), n(fact.kpis.orders), n(fact.previousKpis.orders)],
              [
                t('kpiAverage'),
                money(fact.kpis.averageOrderMinor),
                money(fact.previousKpis.averageOrderMinor),
              ],
              [t('kpiNew'), n(fact.kpis.newCustomers), n(fact.previousKpis.newCustomers)],
              [
                t('kpiRefunds'),
                money(fact.kpis.refundsMinor),
                money(fact.previousKpis.refundsMinor),
              ],
            ]}
          />
        );
      case 'trend':
        return (
          <MiniTable
            caption={`${t('factTrend')} · ${period(fact.from, fact.to)}`}
            head={[
              { label: t('colFrom') },
              { label: t('kpiRevenue'), numeric: true },
              { label: t('kpiOrders'), numeric: true },
            ]}
            rows={fact.points
              .slice(-ROWS)
              .map((p) => [
                formatDay(p.start, locale, 'short'),
                money(p.revenueMinor),
                n(p.orders),
              ])}
          />
        );
      case 'bestSellers':
        return (
          <MiniTable
            caption={`${fact.by === 'units' ? t('factBestUnits') : t('factBestSales')} · ${period(fact.from, fact.to)}`}
            head={[
              { label: t('colProduct') },
              { label: t('colSold'), numeric: true },
              { label: t('colSales'), numeric: true },
            ]}
            rows={fact.rows.map((r) => [
              locale === 'ur' && r.titleUr ? r.titleUr : r.titleEn,
              n(r.units),
              money(r.salesMinor),
            ])}
          />
        );
      case 'demand':
        return (
          <MiniTable
            caption={`${t('factDemand')} · ${period(fact.from, fact.to)}`}
            head={[
              { label: t('colProduct') },
              { label: t('colViews'), numeric: true },
              { label: t('colScore'), numeric: true },
            ]}
            rows={fact.rows.map((r) => [
              locale === 'ur' && r.titleUr ? r.titleUr : r.titleEn,
              n(r.views),
              n(r.score),
            ])}
          />
        );
      case 'lowStock':
        return fact.rows.length === 0 ? (
          <p className="t-small text-muted">{t('factNoLowStock')}</p>
        ) : (
          <MiniTable
            caption={t('factLowStock')}
            head={[
              { label: t('colProduct') },
              { label: t('colInStock'), numeric: true },
              { label: t('colLevel'), numeric: true },
            ]}
            rows={fact.rows.map((r) => [
              r.variant ? `${r.title} · ${r.variant}` : r.title,
              n(r.onHand),
              n(r.lowThreshold),
            ])}
          />
        );
      case 'forecast': {
        const f = fact.forecast;
        const show = (v: number) => (f.metric === 'revenue' ? money(v) : n(v));
        return (
          <div className="flex flex-col gap-2">
            <Badge tone="info" icon={TrendingUp}>
              {t('forecastBadge')}
            </Badge>
            <MiniTable
              caption={`${f.metric === 'revenue' ? t('kpiRevenue') : t('kpiOrders')} · ${t('forecastTotal', { total: show(f.total) })}`}
              head={[{ label: t('colDay') }, { label: t('colForecast'), numeric: true }]}
              rows={f.points.map((p) => [formatDay(p.day, locale, 'short'), show(p.value)])}
            />
          </div>
        );
      }
      case 'products':
        return fact.rows.length === 0 ? (
          <p className="t-small text-muted">{t('factNoProducts')}</p>
        ) : (
          <MiniTable
            caption={t('factProducts')}
            head={[
              { label: t('colProduct') },
              { label: t('colPrice'), numeric: true },
              { label: t('colInStock'), numeric: true },
            ]}
            rows={fact.rows.map((r) => [
              r.title,
              r.priceMinor === null ? '–' : money(r.priceMinor),
              n(r.onHand),
            ])}
          />
        );
    }
  })();

  return (
    <div className="flex flex-col gap-1.5">
      {demo ? <span className="t-small text-warning font-medium">{t('demoData')}</span> : null}
      {body}
    </div>
  );
}

/** Says whether the words were checked, so a reader knows how far to trust them. */
export function CheckBadge({ message }: { message: AssistantMessage }) {
  const t = useTranslations('ai');
  if (message.status !== 'DONE' || message.verified === null) return null;
  return message.verified ? (
    <Badge tone="success" icon={ShieldCheck}>
      {t('checked')}
    </Badge>
  ) : (
    <Badge tone="warning" icon={ShieldAlert}>
      {t('unchecked')}
    </Badge>
  );
}
