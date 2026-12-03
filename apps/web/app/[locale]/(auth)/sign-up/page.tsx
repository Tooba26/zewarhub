import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SignUpForm } from './sign-up-form';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth');
  return { title: t('signUpTitle'), robots: { index: false } };
}

export default function SignUpPage() {
  return <SignUpForm portal="customer" />;
}
