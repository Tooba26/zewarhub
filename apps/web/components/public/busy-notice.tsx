import { Hourglass } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { EmptyState } from '@/components/ui/feedback';

/** Shown when one address has read public pages faster than the limit allows. */
export async function BusyNotice() {
  const t = await getTranslations('storefront');
  return (
    <main id="content" className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-16 sm:px-6">
      <EmptyState icon={Hourglass} title={t('busyTitle')} body={t('busyBody')} />
    </main>
  );
}
