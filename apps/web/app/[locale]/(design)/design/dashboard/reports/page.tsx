import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ReportsView } from './reports-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard');
  return { title: t('navReports') };
}

export default function ReportsPage() {
  return <ReportsView />;
}
