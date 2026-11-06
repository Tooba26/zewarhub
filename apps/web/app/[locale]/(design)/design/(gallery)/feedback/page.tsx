import { PackageOpen } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { Case, Figure } from '@/components/ui/content';
import { Alert, EmptyState, ErrorState, LoadingRows, StatusBadge } from '@/components/ui/feedback';
import { MotionDemo } from '../gallery-interactive';
import { Section } from '../section';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gallery');
  return { title: t('navFeedback') };
}

const statuses = [
  { status: 'draft', key: 'statusDraft' },
  { status: 'submitted', key: 'statusSubmitted' },
  { status: 'underReview', key: 'statusUnderReview' },
  { status: 'moreInfo', key: 'statusMoreInfo' },
  { status: 'approved', key: 'statusApproved' },
  { status: 'rejected', key: 'statusRejected' },
  { status: 'suspended', key: 'statusSuspended' },
] as const;

const cases = ['Fine', 'Artificial', 'Artifact'] as const;

export default async function FeedbackPage() {
  const [t, errors] = await Promise.all([getTranslations('gallery'), getTranslations('errors')]);
  return (
    <>
      <h1 className="t-title mb-8">{t('navFeedback')}</h1>

      <Section title={t('sectionStatus')}>
        <div className="flex flex-wrap gap-2">
          {statuses.map(({ status, key }) => (
            <StatusBadge key={status} status={status}>
              {t(key)}
            </StatusBadge>
          ))}
        </div>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <Alert tone="info" title={t('alertInfoTitle')}>
            {t('alertInfoBody')}
          </Alert>
          <Alert tone="success" title={t('alertSuccessTitle')}>
            {t('alertSuccessBody')}
          </Alert>
          <Alert tone="warning" title={t('alertWarningTitle')}>
            {t('alertWarningBody')}
          </Alert>
          <Alert tone="danger" title={t('alertDangerTitle')}>
            {t('alertDangerBody')}
          </Alert>
        </div>
      </Section>

      <Section title={t('sectionSurfaces')}>
        <div className="grid gap-5 md:grid-cols-3">
          {cases.map((name) => (
            <Case key={name} sheen className="flex flex-col gap-2 p-8">
              <h3 className="t-heading">{t(`case${name}Title`)}</h3>
              <p className="text-muted">{t(`case${name}Body`)}</p>
            </Case>
          ))}
        </div>
      </Section>

      <Section title={t('sectionData')}>
        <p className="t-small text-muted">{t('ibanLabel')}</p>
        <p>
          <Figure>PK36 SCBL 0000 0011 2345 6702</Figure>
        </p>
      </Section>

      <Section title={t('sectionStates')}>
        <div className="grid gap-5 md:grid-cols-3">
          <LoadingRows label={t('skeletonLabel')} />
          <EmptyState
            icon={PackageOpen}
            title={t('emptyTitle')}
            body={t('emptyBody')}
            action={<Button size="sm">{t('emptyAction')}</Button>}
          />
          <ErrorState
            title={t('errorStateTitle')}
            body={t('errorStateBody')}
            action={
              <Button size="sm" variant="secondary">
                {errors('tryAgain')}
              </Button>
            }
          />
        </div>
      </Section>

      <Section title={t('sectionMotion')}>
        <MotionDemo />
      </Section>
    </>
  );
}
