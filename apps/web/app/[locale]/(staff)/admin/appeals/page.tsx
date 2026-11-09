import { APPEAL_STATUSES, type AppealStatus, type StaffAppeal } from '@zewarhub/contracts';
import { ArrowRight, Scale } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { DecideFilter } from '@/components/applications/decide-filter';
import { DecideAppeal } from '@/components/applications/staff-actions';
import { LinkButton } from '@/components/ui/button';
import { Case, GemChip } from '@/components/ui/content';
import { Badge, EmptyState, StatusBadge } from '@/components/ui/feedback';
import { formatDate } from '@/lib/format';
import { serverApi } from '@/lib/server-api';
import { getCurrentUser } from '@/lib/session';
import { STATUS_KEYS } from '@/lib/store-status';

type Props = { searchParams: Promise<{ status?: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('screening');
  return { title: t('appealsTitle') };
}

export default async function AppealsPage({ searchParams }: Props) {
  const { status: requested } = await searchParams;
  const status: AppealStatus = (APPEAL_STATUSES as readonly string[]).includes(requested ?? '')
    ? (requested as AppealStatus)
    : 'OPEN';
  const [t, admin, seller, locale, me, data] = await Promise.all([
    getTranslations('screening'),
    getTranslations('admin'),
    getTranslations('seller'),
    getLocale(),
    getCurrentUser(),
    serverApi<{ items: StaffAppeal[]; open: number }>(`/v1/admin/appeals?status=${status}`),
  ]);
  const canDecide = me?.platformRole === 'ADMIN';

  return (
    <>
      <div>
        <h1 className="t-title">{t('appealsTitle')}</h1>
        <p className="text-muted max-w-2xl">
          {canDecide ? t('appealsLead') : t('appealsLeadReviewer')}
        </p>
      </div>
      <DecideFilter
        label={t('filterLabel')}
        base="/admin/appeals"
        current={status}
        options={APPEAL_STATUSES.map((value) => ({
          value,
          label: t(`appealStatus.${value}`),
          gem: value === 'OPEN' ? 'amethyst' : value === 'GRANTED' ? 'emerald' : 'ruby',
          count: value === 'OPEN' ? data.open : null,
        }))}
      />
      {data.items.length === 0 ? (
        <EmptyState icon={Scale} title={t('appealsEmpty')} body={t('appealsEmptyBody')} />
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {data.items.map((appeal) => (
            <li key={appeal.id}>
              <Case
                gem={appeal.status === 'OPEN' ? 'amethyst' : 'sapphire'}
                className="flex h-full flex-col gap-3"
              >
                <div className="flex items-start gap-3">
                  <GemChip icon={Scale} />
                  <div className="min-w-0 flex-1">
                    <h2 className="t-heading break-words">{appeal.storeName}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <StatusBadge status={STATUS_KEYS[appeal.storeStatus]}>
                        {seller(`status.${STATUS_KEYS[appeal.storeStatus]}`)}
                      </StatusBadge>
                      <Badge
                        tone={
                          appeal.status === 'OPEN'
                            ? 'warning'
                            : appeal.status === 'GRANTED'
                              ? 'success'
                              : 'danger'
                        }
                      >
                        {t(`appealStatus.${appeal.status}`)}
                      </Badge>
                    </div>
                  </div>
                </div>
                {appeal.decisionReason ? (
                  <div>
                    <p className="t-small text-muted">{t('decisionAppealed')}</p>
                    <p className="bg-sunken rounded-lg px-3 py-2 whitespace-pre-line">
                      {appeal.decisionReason}
                    </p>
                  </div>
                ) : null}
                <div>
                  <p className="t-small text-muted">{t('sellerSays')}</p>
                  <blockquote className="border-gold border-s-4 ps-4 whitespace-pre-line">
                    {appeal.message}
                  </blockquote>
                </div>
                <p className="t-small text-muted">
                  <time dateTime={appeal.createdAt}>
                    {formatDate(new Date(appeal.createdAt), locale)}
                  </time>
                </p>
                {appeal.response ? (
                  <p className="bg-sunken rounded-lg px-3 py-2 whitespace-pre-line">
                    {appeal.response}
                  </p>
                ) : null}
                {appeal.status === 'OPEN' && canDecide ? <DecideAppeal appeal={appeal} /> : null}
                <div className="mt-auto">
                  <LinkButton
                    href={`/admin/review/${appeal.storeId}`}
                    variant="ghost"
                    size="sm"
                    aria-label={admin('openCaseFor', { store: appeal.storeName })}
                  >
                    {admin('openCase')}
                    <ArrowRight aria-hidden className="mirror-rtl size-4" />
                  </LinkButton>
                </div>
              </Case>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
