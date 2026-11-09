import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';

export default async function AdminHome() {
  redirect({ href: '/admin/review', locale: await getLocale() });
}
