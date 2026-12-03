import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SignInForm } from '../../../(auth)/sign-in/sign-in-form';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth');
  return { title: t('sellerSignInTitle'), robots: { index: false } };
}

export default function SellerSignInPage() {
  return <SignInForm portal="seller" />;
}
