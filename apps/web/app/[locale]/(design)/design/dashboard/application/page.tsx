import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Case, Stepper } from '@/components/ui/content';
import { Alert, StatusBadge } from '@/components/ui/feedback';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard');
  return { title: t('navApplication') };
}

export default async function ApplicationPage() {
  const [t, gallery] = await Promise.all([
    getTranslations('dashboard'),
    getTranslations('gallery'),
  ]);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="t-title">{t('applicationTitle')}</h1>
        <StatusBadge status="underReview">{gallery('statusUnderReview')}</StatusBadge>
      </div>
      <Case className="p-6">
        <div className="relative">
          <Stepper
            label={gallery('stepsLabel')}
            stateLabels={{
              done: gallery('stepDone'),
              current: gallery('stepCurrent'),
              upcoming: gallery('stepUpcoming'),
            }}
            steps={[
              { label: t('appSubmitted'), state: 'done' },
              { label: t('appReview'), state: 'current' },
              { label: t('appDecision'), state: 'upcoming' },
            ]}
          />
        </div>
      </Case>
      <Alert tone="info" title={gallery('alertInfoTitle')}>
        {gallery('alertInfoBody')}
      </Alert>
    </>
  );
}
