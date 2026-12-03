import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SignUpForm } from '../../../(auth)/sign-up/sign-up-form';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth');
  return { title: t('sellerSignUpTitle'), robots: { index: false } };
}

export default function SellerSignUpPage() {
  return <SignUpForm portal="seller" />;
}
