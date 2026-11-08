import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { VerifyEmail } from './verify-email';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth');
  return { title: t('verifyTitle'), robots: { index: false } };
}

export default function VerifyEmailPage() {
  return <VerifyEmail />;
}
