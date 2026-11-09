import { REPORT_STATUSES, type ReportStatus, type StoreReport } from '@zewarhub/contracts';
import { ArrowRight, Flag } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { DecideFilter } from '@/components/applications/decide-filter';
import { ResolveReport } from '@/components/applications/staff-actions';
import { LinkButton } from '@/components/ui/button';
import { Case, GemChip } from '@/components/ui/content';
import { Badge, EmptyState, StatusBadge } from '@/components/ui/feedback';
import { formatDate } from '@/lib/format';
import { serverApi } from '@/lib/server-api';
import { STATUS_KEYS } from '@/lib/store-status';

type Props = { searchParams: Promise<{ status?: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('screening');
  return { title: t('reportsTitle') };
}

/** Reports from the public. They never change a store by themselves: staff decide what follows. */
export default async function ReportsPage({ searchParams }: Props) {
  const { status: requested } = await searchParams;
  const status: ReportStatus = (REPORT_STATUSES as readonly string[]).includes(requested ?? '')
    ? (requested as ReportStatus)
    : 'OPEN';
  const [t, admin, seller, locale, data] = await Promise.all([
    getTranslations('screening'),
    getTranslations('admin'),
    getTranslations('seller'),
    getLocale(),
    serverApi<{ items: StoreReport[]; open: number }>(`/v1/admin/reports?status=${status}`),
  ]);

  return (
    <>
      <div>
        <h1 className="t-title">{t('reportsTitle')}</h1>
        <p className="text-muted max-w-2xl">{t('reportsLead')}</p>
      </div>
      <DecideFilter
        label={t('filterLabel')}
        base="/admin/reports"
        current={status}
        options={REPORT_STATUSES.map((value) => ({
          value,
          label: t(`reportStatus.${value}`),
          gem: value === 'OPEN' ? 'ruby' : value === 'ACTIONED' ? 'gold' : 'sapphire',
          count: value === 'OPEN' ? data.open : null,
        }))}
      />
      {data.items.length === 0 ? (
        <EmptyState icon={Flag} title={t('reportsEmpty')} body={t('reportsEmptyBody')} />
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {data.items.map((report) => (
            <li key={report.id}>
              <Case
                gem={report.status === 'OPEN' ? 'ruby' : 'sapphire'}
                className="flex h-full flex-col gap-3"
              >
                <div className="flex items-start gap-3">
                  <GemChip icon={Flag} />
                  <div className="min-w-0 flex-1">
                    <h2 className="t-heading break-words">{report.storeName}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <StatusBadge status={STATUS_KEYS[report.storeStatus]}>
                        {seller(`status.${STATUS_KEYS[report.storeStatus]}`)}
                      </StatusBadge>
                      <Badge tone="warning">{admin(`reportCategories.${report.category}`)}</Badge>
                    </div>
                  </div>
                </div>
                <p className="whitespace-pre-line">{report.details}</p>
                <p className="t-small text-muted">
                  <time dateTime={report.createdAt}>
                    {formatDate(new Date(report.createdAt), locale)}
                  </time>
                  {report.reporterEmail ? (
                    <>
                      {' · '}
                      <bdi dir="ltr">{report.reporterEmail}</bdi>
                    </>
                  ) : null}
                </p>
                {report.resolutionNote ? (
                  <p className="bg-sunken t-small rounded-lg px-3 py-2">{report.resolutionNote}</p>
                ) : null}
                {report.status === 'OPEN' ? <ResolveReport report={report} /> : null}
                <div className="mt-auto">
                  <LinkButton
                    href={`/admin/review/${report.storeId}`}
                    variant="ghost"
                    size="sm"
                    aria-label={admin('openCaseFor', { store: report.storeName })}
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
