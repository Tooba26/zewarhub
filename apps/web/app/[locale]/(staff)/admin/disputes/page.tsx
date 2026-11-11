import { DISPUTE_STATUSES, type DisputeStatus, type DisputeSummary } from '@zewarhub/contracts';
import { Film, ShieldQuestion, Sparkles } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { DecideFilter } from '@/components/applications/decide-filter';
import { ResolveDispute } from '@/components/applications/dispute-actions';
import { Case, GemChip } from '@/components/ui/content';
import { Alert, Badge, EmptyState } from '@/components/ui/feedback';
import { formatDate } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

type Props = { searchParams: Promise<{ status?: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('disputes');
  return { title: t('title') };
}

/**
 * Photos whose AI signals disagree with the seller's disclosure. Signals are not proof: people
 * decide, with a reason, and nothing changes until they do.
 */
export default async function DisputesPage({ searchParams }: Props) {
  const { status: requested } = await searchParams;
  const status: DisputeStatus = (DISPUTE_STATUSES as readonly string[]).includes(requested ?? '')
    ? (requested as DisputeStatus)
    : 'OPEN';
  const [t, media, locale, disputes] = await Promise.all([
    getTranslations('disputes'),
    getTranslations('catalog.media'),
    getLocale(),
    serverApi<DisputeSummary[]>(`/v1/admin/disputes?status=${status}`),
  ]);

  return (
    <>
      <div>
        <h1 className="t-title">{t('title')}</h1>
        <p className="text-muted max-w-2xl">{t('lead')}</p>
      </div>
      <DecideFilter
        label={t('filterLabel')}
        base="/admin/disputes"
        current={status}
        options={DISPUTE_STATUSES.map((value) => ({
          value,
          label: t(`statuses.${value}`),
          gem: value === 'OPEN' ? 'ruby' : value === 'UPHELD' ? 'gold' : 'jade',
          count: value === status ? disputes.length : null,
        }))}
      />
      {disputes.length === 0 ? (
        <EmptyState icon={Sparkles} title={t('empty')} body={t('emptyBody')} />
      ) : (
        <ul className="grid gap-4 xl:grid-cols-2">
          {disputes.map((d) => (
            <li key={d.id}>
              <Case
                gem={d.status === 'OPEN' ? 'ruby' : 'jade'}
                className="flex h-full flex-col gap-4 sm:flex-row"
              >
                <div className="velvet flex aspect-square w-full shrink-0 items-center justify-center self-start overflow-hidden rounded-2xl sm:w-44">
                  {d.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived storage links
                    <img src={d.previewUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <Film aria-hidden className="text-muted size-8" />
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <GemChip icon={ShieldQuestion} />
                    <div className="min-w-0">
                      <h2 className="t-heading break-words">{d.productTitle}</h2>
                      <p className="t-small text-muted">{d.storeName}</p>
                    </div>
                  </div>
                  <dl className="t-small grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                    <dt className="text-muted">{t('declared')}</dt>
                    <dd>{media(`disclosures.${d.declared}`)}</dd>
                    <dt className="text-muted">{t('suggested')}</dt>
                    <dd>{media(`disclosures.${d.suggested}`)}</dd>
                    <dt className="text-muted">{t('opened')}</dt>
                    <dd>
                      <time dateTime={d.openedAt}>{formatDate(new Date(d.openedAt), locale)}</time>
                    </dd>
                  </dl>
                  <div>
                    <p className="t-small font-medium">{t('signals')}</p>
                    <ul className="mt-1 flex flex-wrap gap-1.5">
                      {d.signals.map((s, i) => (
                        <li key={i}>
                          <Badge tone={s.suggests ? 'warning' : 'neutral'} icon={Sparkles}>
                            {t(`signalKinds.${s.kind}`)}: {s.detail}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Alert tone="info" title={t('notProof')} />
                  {d.status === 'OPEN' ? (
                    <ResolveDispute dispute={d} />
                  ) : (
                    <div className="t-small flex flex-col gap-1">
                      <Badge tone={d.status === 'UPHELD' ? 'warning' : 'neutral'}>
                        {t(`statuses.${d.status}`)}
                        {d.corrected ? ` · ${media(`disclosures.${d.corrected}`)}` : ''}
                      </Badge>
                      {d.note ? <p className="whitespace-pre-line">{d.note}</p> : null}
                    </div>
                  )}
                </div>
              </Case>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
