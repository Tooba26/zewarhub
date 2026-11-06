import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';
import { SiteHeader } from '@/components/shell/site';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';
import { RegisterWizard } from './register-wizard';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('register');
  return { title: t('title') };
}

export default async function RegisterPage() {
  const jar = await cookies();
  return (
    <>
      <SiteHeader theme={parseTheme(jar.get(THEME_COOKIE)?.value)} />
      <RegisterWizard />
    </>
  );
}
