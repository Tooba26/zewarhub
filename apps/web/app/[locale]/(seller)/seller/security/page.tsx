import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { getCurrentUser } from '@/lib/session';
import { ChangePasswordCard, SessionsCard, TwoFactorCard } from './security-cards';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('seller');
  return { title: t('navSecurity') };
}

export default async function SecurityPage() {
  const [t, user] = await Promise.all([getTranslations('seller'), getCurrentUser()]);
  if (!user) return null;
  return (
    <>
      <div>
        <h1 className="t-title">{t('navSecurity')}</h1>
        <p className="text-muted">{t('securityLead')}</p>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <TwoFactorCard enabled={user.twoFactorEnabled} email={user.email} />
        <div className="flex flex-col gap-5">
          <ChangePasswordCard />
          <SessionsCard />
        </div>
      </div>
    </>
  );
}
