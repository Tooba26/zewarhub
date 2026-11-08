import { ShieldAlert, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LinkButton } from '@/components/ui/button';
import { Case } from '@/components/ui/content';
import { Alert } from '@/components/ui/feedback';
import { getCurrentUser } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('seller');
  return { title: t('navOverview') };
}

export default async function SellerHomePage() {
  const [t, user] = await Promise.all([getTranslations('seller'), getCurrentUser()]);
  if (!user) return null;

  return (
    <>
      <div>
        <h1 className="t-title">{t('welcome', { name: user.name })}</h1>
        <p className="text-muted">{t('welcomeLead')}</p>
      </div>

      {user.twoFactorEnabled ? null : (
        <Alert tone="warning" title={t('twoFactorNudgeTitle')}>
          {t('twoFactorNudgeBody')}
        </Alert>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Case className="flex flex-col items-start gap-3">
          <h2 className="t-heading">{t('nextStepTitle')}</h2>
          <p className="text-muted">{t('nextStepBody')}</p>
        </Case>
        <Case className="flex flex-col items-start gap-3">
          {user.twoFactorEnabled ? (
            <ShieldCheck aria-hidden className="text-success size-7" />
          ) : (
            <ShieldAlert aria-hidden className="text-warning size-7" />
          )}
          <h2 className="t-heading">{t('securityTitle')}</h2>
          <p className="text-muted">{user.twoFactorEnabled ? t('securityOn') : t('securityOff')}</p>
          <LinkButton href="/seller/security" variant="secondary" size="sm">
            {t('manageSecurity')}
          </LinkButton>
        </Case>
      </div>
    </>
  );
}
