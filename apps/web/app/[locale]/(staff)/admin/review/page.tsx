import {
  QUEUE_FILTERS,
  type QueueCounts,
  type ReviewQueueItem,
  type StoreStatus,
} from '@zewarhub/contracts';
import { ArrowRight, Hourglass, Inbox, MapPin, UserRound } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { LinkButton } from '@/components/ui/button';
import { Case, Figure, GemChip } from '@/components/ui/content';
import { Badge, EmptyState, StatusBadge } from '@/components/ui/feedback';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/cn';
import { daysSince, formatDate, formatNumber } from '@/lib/format';
import { serverApi } from '@/lib/server-api';
import { STATUS_GEM, STATUS_KEYS } from '@/lib/store-status';

type Props = { searchParams: Promise<{ status?: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin');
  return { title: t('queueTitle') };
}

export default async function ReviewQueuePage({ searchParams }: Props) {
  const { status: requested } = await searchParams;
  const status: StoreStatus = (QUEUE_FILTERS as readonly string[]).includes(requested ?? '')
    ? (requested as StoreStatus)
    : 'SUBMITTED';
  const [t, seller, screening, locale, queue] = await Promise.all([
    getTranslations('admin'),
    getTranslations('seller'),
    getTranslations('screening'),
    getLocale(),
    serverApi<{ items: ReviewQueueItem[]; counts: QueueCounts }>(
      `/v1/admin/review-queue?status=${status}`,
    ),
  ]);
  const days = new Intl.RelativeTimeFormat(locale === 'ur' ? 'ur-PK' : 'en-PK', {
    numeric: 'auto',
  });

  return (
    <>
      <div>
        <h1 className="t-title">{t('queueTitle')}</h1>
        <p className="text-muted max-w-2xl">{t('queueLead')}</p>
      </div>

      <nav aria-label={t('filters')}>
        <ul className="flex flex-wrap gap-2">
          {QUEUE_FILTERS.map((filter) => (
            <li key={filter}>
              <Link
                href={`/admin/review?status=${filter}`}
                aria-current={filter === status ? 'page' : undefined}
                className={cn(
                  `hl gem-${STATUS_GEM[filter]} queue-chip inline-flex min-h-11 items-center gap-2 rounded-full border px-4`,
                  filter === status ? 'queue-chip-active font-semibold' : 'border-rule text-muted',
                )}
              >
                {seller(`status.${STATUS_KEYS[filter]}`)}
                <Figure className="queue-count t-small rounded-full px-2">
                  {formatNumber(queue.counts[filter], locale)}
                </Figure>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {queue.items.length === 0 ? (
        <EmptyState icon={Inbox} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {queue.items.map((item) => {
            const waited = daysSince(item.since);
            return (
              <li key={item.storeId}>
                <Case sheen gem={STATUS_GEM[item.status]} className="flex h-full flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <GemChip icon={Hourglass} />
                    <div className="min-w-0 flex-1">
                      <h2 className="t-heading break-words">{item.storeName}</h2>
                      <p className="t-small text-muted">
                        {item.storeTypes
                          .map((type) => seller(`types.${type as 'FINE_JEWELLERY'}`))
                          .join(locale === 'ur' ? '، ' : ', ')}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={STATUS_KEYS[item.status]}>
                      {seller(`status.${STATUS_KEYS[item.status]}`)}
                    </StatusBadge>
                    {item.risk ? (
                      <Badge
                        tone={
                          item.risk.band === 'HIGH'
                            ? 'danger'
                            : item.risk.band === 'MEDIUM'
                              ? 'warning'
                              : 'success'
                        }
                      >
                        {screening('bandScore', {
                          band: screening(`bands.${item.risk.band}`),
                          score: item.risk.score,
                        })}
                      </Badge>
                    ) : null}
                    {item.submissionNumber ? (
                      <span className="t-small text-muted">
                        {t('submission', { number: item.submissionNumber })}
                      </span>
                    ) : null}
                  </div>
                  <dl className="t-small flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <dt className="sr-only">{t('waitingLabel')}</dt>
                      <Hourglass aria-hidden className="text-muted size-4" />
                      <dd>
                        {days.format(-waited, 'day')} ·{' '}
                        <time dateTime={item.since}>
                          {formatDate(new Date(item.since), locale)}
                        </time>
                      </dd>
                    </div>
                    {item.city ? (
                      <div className="flex items-center gap-2">
                        <dt className="sr-only">{t('cityLabel')}</dt>
                        <MapPin aria-hidden className="text-muted size-4" />
                        <dd>{item.city}</dd>
                      </div>
                    ) : null}
                    <div className="flex items-center gap-2">
                      <dt className="sr-only">{t('assigneeLabel')}</dt>
                      <UserRound aria-hidden className="text-muted size-4" />
                      <dd>
                        {item.assignee
                          ? t('assignedTo', { name: item.assignee.name })
                          : t('unassigned')}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-auto">
                    <LinkButton
                      href={`/admin/review/${item.storeId}`}
                      variant="secondary"
                      size="sm"
                      aria-label={t('openCaseFor', { store: item.storeName })}
                    >
                      {t('openCase')}
                      <ArrowRight aria-hidden className="mirror-rtl size-4" />
                    </LinkButton>
                  </div>
                </Case>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
