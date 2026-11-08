import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TwoFactorForm } from './two-factor-form';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth');
  return { title: t('twoFactorTitle'), robots: { index: false } };
}

export default function TwoFactorPage() {
  return <TwoFactorForm />;
}
