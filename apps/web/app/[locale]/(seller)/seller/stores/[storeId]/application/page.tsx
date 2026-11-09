import type {
  Application,
  DomainVerification,
  FileSummary,
  StoreStatus,
} from '@zewarhub/contracts';
import { CircleCheck, Clock, MessageCircleQuestion, type LucideIcon } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { SECTIONS, SectionDetails } from '@/components/applications/application-details';
import { StatusTimeline } from '@/components/applications/status-timeline';
import { Case, GemChip, Stepper, type StepState } from '@/components/ui/content';
import { Alert } from '@/components/ui/feedback';
import { formatDate } from '@/lib/format';
import { serverApi, ServerApiError } from '@/lib/server-api';
import { STATUS_GEM } from '@/lib/store-status';
import { ApplicationWizard } from './application-wizard';
import { AppealForm, DomainProof } from './seller-extras';
import { RequestItems } from '@/components/applications/request-items';

type Props = { params: Promise<{ storeId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('application');
  return { title: t('title') };
}

/** Where the store is on the road from draft to decision. */
function journey(status: StoreStatus): StepState[] {
  const at = {
    DRAFT: 0,
    MORE_INFO_REQUIRED: 0,
    SUBMITTED: 1,
    UNDER_REVIEW: 2,
    APPROVED: 4,
    REJECTED: 4,
    SUSPENDED: 4,
  }[status];
  return [0, 1, 2, 3].map((step) => (step < at ? 'done' : step === at ? 'current' : 'upcoming'));
}

const STATUS_ICON: Partial<Record<StoreStatus, LucideIcon>> = {
  SUBMITTED: Clock,
  UNDER_REVIEW: Clock,
  APPROVED: CircleCheck,
};

export default async function ApplicationPage({ params }: Props) {
  const { storeId } = await params;
  const [t, screening, locale] = await Promise.all([
    getTranslations('application'),
    getTranslations('screening'),
    getLocale(),
  ]);
  let app: Application;
  let files: FileSummary[];
  let proof: DomainVerification | null;
  try {
    [app, files, proof] = await Promise.all([
      serverApi<Application>(`/v1/stores/${storeId}/application`),
      serverApi<FileSummary[]>(`/v1/stores/${storeId}/files`),
      serverApi<DomainVerification | null>(`/v1/stores/${storeId}/domain-verification`).catch(
        () => null,
      ),
    ]);
  } catch (error) {
    // Only owners can open the application; everyone else sees the same as a missing page.
    if (error instanceof ServerApiError && (error.status === 403 || error.status === 404)) {
      notFound();
    }
    throw error;
  }

  const steps = journey(app.status);
  const lastReason = [...app.history]
    .reverse()
    .find((event) => event.reason && event.by === 'staff');
  const Icon = STATUS_ICON[app.status] ?? MessageCircleQuestion;

  return (
    <>
      <div>
        <h1 className="t-title">{t('title')}</h1>
        <p className="text-muted max-w-2xl">{t('lead')}</p>
      </div>

      <Stepper
        label={t('journey')}
        steps={(
          ['journeyApply', 'journeySubmitted', 'journeyReview', 'journeyDecision'] as const
        ).map((key, index) => ({ label: t(key), state: steps[index] ?? 'upcoming' }))}
        stateLabels={{
          done: t('stateDone'),
          current: t('stateCurrent'),
          upcoming: t('stateUpcoming'),
        }}
      />

      {app.status === 'MORE_INFO_REQUIRED' && app.openRequest ? (
        <Case sheen gem="gold" className="flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <GemChip icon={MessageCircleQuestion} />
            <div>
              <h2 className="t-heading">{t('requestTitle')}</h2>
              <p className="t-small text-muted">
                <time dateTime={app.openRequest.createdAt}>
                  {formatDate(new Date(app.openRequest.createdAt), locale)}
                </time>
              </p>
            </div>
          </div>
          <blockquote className="border-gold border-s-4 ps-4 whitespace-pre-line">
            {app.openRequest.message}
          </blockquote>
          <RequestItems items={app.openRequest.items} />
        </Case>
      ) : null}

      {app.editable ? (
        <ApplicationWizard storeId={storeId} initial={app} files={files} />
      ) : (
        <>
          <Case sheen gem={STATUS_GEM[app.status]} className="flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <GemChip icon={Icon} />
              <div>
                <h2 className="t-heading">{t(`statusTitle.${app.status}`)}</h2>
                <p className="text-muted">{t(`statusBody.${app.status}`)}</p>
                {app.submittedAt ? (
                  <p className="t-small text-muted mt-1">
                    {t('submittedOn')}{' '}
                    <time dateTime={app.submittedAt}>
                      {formatDate(new Date(app.submittedAt), locale)}
                    </time>
                  </p>
                ) : null}
              </div>
            </div>
            {lastReason?.reason &&
            (app.status === 'REJECTED' ||
              app.status === 'SUSPENDED' ||
              app.status === 'APPROVED') ? (
              <Alert
                tone={app.status === 'APPROVED' ? 'success' : 'danger'}
                title={t('reasonLabel')}
              >
                <p className="whitespace-pre-line">{lastReason.reason}</p>
              </Alert>
            ) : null}
          </Case>

          <section className="flex flex-col gap-3">
            <h2 className="t-heading">{t('yourAnswers')}</h2>
            <div className="grid gap-3 lg:grid-cols-2">
              {SECTIONS.map((section) => (
                <section key={section} className="glass rounded-2xl p-5">
                  <h3 className="font-semibold">{t(`steps.${section}`)}</h3>
                  <div className="mt-2">
                    <SectionDetails
                      section={section}
                      values={app.fields}
                      cnicLast4={app.cnicLast4}
                      ntnLast4={app.ntnLast4}
                      documents={app.documents}
                    />
                  </div>
                </section>
              ))}
            </div>
          </section>
        </>
      )}

      {app.canAppeal ? <AppealForm storeId={storeId} /> : null}
      {app.appeal ? (
        <Case
          gem={app.appeal.status === 'DENIED' ? 'ruby' : 'amethyst'}
          className="flex flex-col gap-2"
        >
          <h2 className="t-heading">{screening(`sellerAppeal.${app.appeal.status}`)}</h2>
          <blockquote className="border-gold border-s-4 ps-4 whitespace-pre-line">
            {app.appeal.message}
          </blockquote>
          {app.appeal.response ? (
            <Alert
              tone={app.appeal.status === 'GRANTED' ? 'success' : 'info'}
              title={screening('responseFromZewarHub')}
            >
              <p className="whitespace-pre-line">{app.appeal.response}</p>
            </Alert>
          ) : null}
        </Case>
      ) : null}

      {proof && 'domain' in proof ? <DomainProof storeId={storeId} initial={proof} /> : null}

      {app.history.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="t-heading">{t('historyTitle')}</h2>
          <StatusTimeline
            events={app.history.map((event) => ({
              id: event.id,
              to: event.to,
              reason: event.reason,
              at: event.at,
              by: event.by === 'owner' ? t('byOwner') : t('byStaff'),
            }))}
          />
        </section>
      ) : null}
    </>
  );
}
