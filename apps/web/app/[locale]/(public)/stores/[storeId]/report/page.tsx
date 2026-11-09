import type { PublicStore } from '@zewarhub/contracts';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Breadcrumbs } from '@/components/ui/content';
import { serverApi, ServerApiError } from '@/lib/server-api';
import { ReportForm } from './report-form';

type Props = { params: Promise<{ storeId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storePage');
  return { title: t('reportTitle') };
}

export default async function ReportStorePage({ params }: Props) {
  const { storeId } = await params;
  const t = await getTranslations('storePage');
  let store: PublicStore;
  try {
    store = await serverApi<PublicStore>(`/v1/public/stores/${storeId}`);
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    throw error;
  }

  return (
    <main
      id="content"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6"
    >
      <Breadcrumbs
        label={t('breadcrumb')}
        items={[{ label: store.name, href: `/stores/${store.id}` }, { label: t('reportTitle') }]}
      />
      <div>
        <h1 className="t-title">{t('reportTitle')}</h1>
        <p className="text-muted">{t('reportLead', { store: store.name })}</p>
      </div>
      <ReportForm storeId={store.id} siteKey={process.env['TURNSTILE_SITE_KEY'] ?? null} />
    </main>
  );
}
