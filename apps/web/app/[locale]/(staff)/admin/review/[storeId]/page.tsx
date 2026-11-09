import type { ReviewCase } from '@zewarhub/contracts';
import {
  CircleAlert,
  CircleCheck,
  Mail,
  MessageCircleQuestion,
  Phone,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { getCurrentUser } from '@/lib/session';
import { notFound } from 'next/navigation';
import { SECTIONS, SectionDetails } from '@/components/applications/application-details';
import { RiskPanel } from '@/components/applications/risk-panel';
import {
  DecideAppeal,
  RerunScreening,
  ResolveReport,
} from '@/components/applications/staff-actions';
import { StatusTimeline } from '@/components/applications/status-timeline';
import { Breadcrumbs, Case, GemChip } from '@/components/ui/content';
import { Badge, StatusBadge } from '@/components/ui/feedback';
import { formatDate } from '@/lib/format';
import { serverApi, ServerApiError } from '@/lib/server-api';
import { STATUS_GEM, STATUS_KEYS } from '@/lib/store-status';
import { RequestItems } from '@/components/applications/request-items';
import { DecisionPanel, NotesPanel, RevealNumber, ViewDocument } from './case-actions';

type Props = { params: Promise<{ storeId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin');
  return { title: t('caseTitle') };
}

export default async function ReviewCasePage({ params }: Props) {
  const { storeId } = await params;
  const [t, seller, application, screening, locale, me] = await Promise.all([
    getTranslations('admin'),
    getTranslations('seller'),
    getTranslations('application'),
    getTranslations('screening'),
    getLocale(),
    getCurrentUser(),
  ]);
  let review: ReviewCase;
  try {
    review = await serverApi<ReviewCase>(`/v1/admin/stores/${storeId}/review`);
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 404) notFound();
    throw error;
  }
  const { store, owner, submission } = review;
  const statusKey = STATUS_KEYS[store.status];

  return (
    <>
      <Breadcrumbs
        label={t('breadcrumb')}
        items={[{ label: t('queueTitle'), href: '/admin/review' }, { label: store.name }]}
      />

      <Case sheen gem={STATUS_GEM[store.status]} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="t-title break-words">{store.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <StatusBadge status={statusKey}>{seller(`status.${statusKey}`)}</StatusBadge>
              {submission ? (
                <span className="t-small text-muted">
                  {t('submission', { number: submission.number })} ·{' '}
                  <time dateTime={submission.submittedAt}>
                    {formatDate(new Date(submission.submittedAt), locale)}
                  </time>
                </span>
              ) : null}
            </div>
          </div>
          <p className="t-small text-muted flex items-center gap-2">
            <UserRound aria-hidden className="size-4" />
            {review.assignee ? t('assignedTo', { name: review.assignee.name }) : t('unassigned')}
          </p>
        </div>
        <dl className="grid gap-2 sm:grid-cols-3">
          <div className="flex items-center gap-2">
            <dt className="sr-only">{t('ownerName')}</dt>
            <UserRound aria-hidden className="text-muted size-4 shrink-0" />
            <dd className="min-w-0 break-words">{owner.name}</dd>
          </div>
          <div className="flex items-center gap-2">
            <dt className="sr-only">{t('ownerEmail')}</dt>
            <Mail aria-hidden className="text-muted size-4 shrink-0" />
            <dd className="min-w-0 break-all">
              <bdi dir="ltr">{owner.email}</bdi>
            </dd>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <dt className="sr-only">{t('ownerPhone')}</dt>
            <Phone aria-hidden className="text-muted size-4 shrink-0" />
            <dd className="flex flex-wrap items-center gap-2">
              {owner.phoneNumber ? <bdi dir="ltr">{owner.phoneNumber}</bdi> : t('noPhone')}
              <Badge
                tone={owner.phoneVerified ? 'success' : 'warning'}
                icon={owner.phoneVerified ? CircleCheck : CircleAlert}
              >
                {owner.phoneVerified ? t('phoneVerified') : t('phoneNotVerified')}
              </Badge>
              {owner.twoFactorEnabled ? (
                <Badge tone="success" icon={ShieldCheck}>
                  {t('ownerTwoFactor')}
                </Badge>
              ) : null}
            </dd>
          </div>
        </dl>
      </Case>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {review.appeal ? (
            <Case
              gem={review.appeal.status === 'OPEN' ? 'amethyst' : 'sapphire'}
              className="flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="t-heading">{screening('appealTitle')}</h2>
                <Badge
                  tone={
                    review.appeal.status === 'OPEN'
                      ? 'warning'
                      : review.appeal.status === 'GRANTED'
                        ? 'success'
                        : 'danger'
                  }
                >
                  {screening(`appealStatus.${review.appeal.status}`)}
                </Badge>
              </div>
              <blockquote className="border-gold border-s-4 ps-4 whitespace-pre-line">
                {review.appeal.message}
              </blockquote>
              {review.appeal.response ? (
                <p className="bg-sunken rounded-lg px-3 py-2 whitespace-pre-line">
                  {review.appeal.response}
                </p>
              ) : null}
              {review.appeal.status === 'OPEN' && me?.platformRole === 'ADMIN' ? (
                <DecideAppeal appeal={review.appeal} />
              ) : null}
            </Case>
          ) : null}

          <RiskPanel risk={review.risk} action={<RerunScreening storeId={store.id} />} />

          {submission ? (
            <section className="flex flex-col gap-3">
              <h2 className="t-heading">{t('submissionTitle')}</h2>
              <div className="grid gap-3 lg:grid-cols-2">
                {SECTIONS.map((section) => (
                  <section key={section} className="glass rounded-2xl p-5">
                    <h3 className="font-semibold">{application(`steps.${section}`)}</h3>
                    <div className="mt-2">
                      <SectionDetails
                        section={section}
                        values={submission.snapshot.fields}
                        cnicLast4={submission.snapshot.cnicLast4}
                        ntnLast4={submission.snapshot.ntnLast4}
                        documents={submission.snapshot.documents}
                        cnicExtra={
                          submission.snapshot.cnicLast4 ? (
                            <RevealNumber storeId={store.id} field="CNIC" />
                          ) : null
                        }
                        documentExtra={(fileId) => {
                          const state = review.documentStatus[fileId] ?? 'REMOVED';
                          const doc = submission.snapshot.documents.find(
                            (d) => d.fileId === fileId,
                          );
                          return (
                            <>
                              <Badge
                                tone={state === 'CLEAN' ? 'success' : 'warning'}
                                icon={state === 'CLEAN' ? CircleCheck : CircleAlert}
                              >
                                {t(`docStatus.${state}`)}
                              </Badge>
                              <ViewDocument
                                storeId={store.id}
                                fileId={fileId}
                                fileName={doc?.fileName ?? ''}
                                available={state === 'CLEAN'}
                              />
                            </>
                          );
                        }}
                      />
                    </div>
                  </section>
                ))}
              </div>
            </section>
          ) : (
            <p className="text-muted">{t('noSubmission')}</p>
          )}

          {review.reports.length > 0 ? (
            <section className="flex flex-col gap-3">
              <h2 className="t-heading">{screening('reportsTitle')}</h2>
              <ul className="flex flex-col gap-3">
                {review.reports.map((report) => (
                  <li key={report.id}>
                    <Case
                      gem={report.status === 'OPEN' ? 'ruby' : 'sapphire'}
                      className="flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium">{t(`reportCategories.${report.category}`)}</p>
                        <Badge tone={report.status === 'OPEN' ? 'warning' : 'neutral'}>
                          {screening(`reportStatus.${report.status}`)}
                        </Badge>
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
                        <p className="bg-sunken t-small rounded-lg px-3 py-2">
                          {report.resolutionNote}
                        </p>
                      ) : null}
                      {report.status === 'OPEN' ? <ResolveReport report={report} /> : null}
                    </Case>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {review.requests.length > 0 ? (
            <section className="flex flex-col gap-3">
              <h2 className="t-heading">{t('requestsTitle')}</h2>
              <ul className="flex flex-col gap-3">
                {review.requests.map((request) => (
                  <li key={request.id}>
                    <Case
                      gem={request.resolvedAt ? 'emerald' : 'gold'}
                      className="flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <GemChip icon={MessageCircleQuestion} />
                        <Badge
                          tone={request.resolvedAt ? 'success' : 'warning'}
                          icon={request.resolvedAt ? CircleCheck : CircleAlert}
                        >
                          {request.resolvedAt ? t('requestAnswered') : t('requestOpen')}
                        </Badge>
                      </div>
                      <p className="whitespace-pre-line">{request.message}</p>
                      <RequestItems items={request.items} />
                      <p className="t-small text-muted">
                        <time dateTime={request.createdAt}>
                          {formatDate(new Date(request.createdAt), locale)}
                        </time>
                      </p>
                    </Case>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {review.history.length > 0 ? (
            <section className="flex flex-col gap-3">
              <h2 className="t-heading">{t('historyTitle')}</h2>
              <StatusTimeline
                events={review.history.map((event) => ({
                  id: event.id,
                  to: event.to,
                  reason: event.reason,
                  at: event.at,
                  by: event.actor.name,
                }))}
              />
            </section>
          ) : null}
        </div>

        <aside className="flex flex-col gap-6" aria-label={t('panelLabel')}>
          <DecisionPanel
            storeId={store.id}
            status={store.status}
            actions={review.actions}
            reports={review.reports.filter((r) => r.status === 'OPEN')}
          />
          <NotesPanel storeId={store.id} notes={review.notes} />
        </aside>
      </div>
    </>
  );
}
