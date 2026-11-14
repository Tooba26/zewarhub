import {
  roleAllows,
  type StorePolicies,
  type StoreSummary,
  type TrustScore,
} from '@zewarhub/contracts';
import { CircleCheck, CircleDashed, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Case, Figure, GemChip } from '@/components/ui/content';
import { formatNumber } from '@/lib/format';
import { serverApi } from '@/lib/server-api';
import { PoliciesForm } from './policies-form';

type Props = { params: Promise<{ storeId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('profile');
  return { title: t('title') };
}

/**
 * What customers will be told about the store: its trust score with every criterion behind it,
 * and its policies. Internal risk findings are never shown here or anywhere public.
 */
export default async function ProfilePage({ params }: Props) {
  const { storeId } = await params;
  const [t, locale, store, trust, policies] = await Promise.all([
    getTranslations('profile'),
    getLocale(),
    serverApi<StoreSummary>(`/v1/stores/${storeId}`),
    serverApi<TrustScore>(`/v1/stores/${storeId}/trust`),
    serverApi<StorePolicies | null>(`/v1/stores/${storeId}/policies`),
  ]);
  const approved = store.status === 'APPROVED';

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="t-title">{t('title')}</h1>
        <p className="text-muted">{t('lead')}</p>
      </div>

      <Case gem="emerald" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <GemChip icon={ShieldCheck} />
          <div className="min-w-0 flex-1">
            <h2 className="t-heading">{t('trustTitle')}</h2>
            <p className="t-small text-muted">
              {approved ? t('trustLead') : t('trustNotApproved')}
            </p>
          </div>
          <p
            className="text-4xl font-semibold"
            aria-label={t('scoreLabel', { score: trust.score })}
          >
            <Figure>{formatNumber(trust.score, locale)}</Figure>
            <span className="t-small text-muted font-normal"> / 100</span>
          </p>
        </div>
        <div aria-hidden className="bg-sunken h-2 rounded-full">
          <div
            className="bar-grow bg-chart h-2 rounded-full"
            style={{ width: `${String(trust.score)}%` }}
          />
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {trust.criteria.map((c) => (
            <li key={c.key} className="flex items-start gap-3">
              {c.met ? (
                <CircleCheck aria-hidden className="text-success mt-0.5 size-5 shrink-0" />
              ) : (
                <CircleDashed aria-hidden className="text-muted mt-0.5 size-5 shrink-0" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block">{t(`criteria.${c.key}`)}</span>
                <span className="t-small text-muted">
                  {c.met ? t('met') : t('notMet')} ·{' '}
                  {t('points', {
                    points: formatNumber(c.points, locale),
                    outOf: formatNumber(c.outOf, locale),
                  })}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <p className="t-small text-muted">{t('notGuarantee')}</p>
      </Case>

      <PoliciesForm
        storeId={storeId}
        initial={policies}
        editable={roleAllows(store.role, 'store.update')}
      />
    </div>
  );
}
