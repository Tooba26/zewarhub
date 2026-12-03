import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { getCurrentUser } from '@/lib/session';
import { DeleteAccountCard, ExportCard } from './privacy-cards';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('privacyTitle'), robots: { index: false } };
}

export default async function PrivacyPage() {
  const [t, user] = await Promise.all([getTranslations('account'), getCurrentUser()]);
  if (!user) return null;
  return (
    <>
      <div>
        <h1 className="t-title">{t('privacyTitle')}</h1>
        <p className="text-muted">{t('privacyLead')}</p>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <ExportCard />
        <DeleteAccountCard blocked={user.hasStores || user.platformRole !== 'NONE'} />
      </div>
    </>
  );
}
