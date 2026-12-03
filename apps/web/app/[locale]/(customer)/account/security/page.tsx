import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import {
  ChangePasswordCard,
  PhoneCard,
  SessionsCard,
  TwoFactorCard,
} from '@/components/auth/security-cards';
import { getCurrentUser } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('navSecurity'), robots: { index: false } };
}

/** The same sign-in and security tools as the seller area, for customers. */
export default async function AccountSecurityPage() {
  const [t, seller, user] = await Promise.all([
    getTranslations('account'),
    getTranslations('seller'),
    getCurrentUser(),
  ]);
  if (!user) return null;
  return (
    <>
      <div>
        <h1 className="t-title">{t('navSecurity')}</h1>
        <p className="text-muted">{seller('securityLead')}</p>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="flex flex-col gap-5">
          <TwoFactorCard enabled={user.twoFactorEnabled} email={user.email} />
          <PhoneCard phoneNumber={user.phoneNumber} verified={user.phoneNumberVerified} />
        </div>
        <div className="flex flex-col gap-5">
          <ChangePasswordCard />
          <SessionsCard />
        </div>
      </div>
    </>
  );
}
