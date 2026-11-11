import { roleAllows, type StoreSummary } from '@zewarhub/contracts';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Alert } from '@/components/ui/feedback';
import { Link } from '@/i18n/navigation';
import { serverApi } from '@/lib/server-api';
import { ImportWizard } from './import-wizard';

type Props = { params: Promise<{ storeId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('catalog.import');
  return { title: t('title') };
}

export default async function ImportPage({ params }: Props) {
  const { storeId } = await params;
  const [t, store] = await Promise.all([
    getTranslations('catalog.import'),
    serverApi<StoreSummary>(`/v1/stores/${storeId}`),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href={`/seller/stores/${storeId}/products`}
          className="link t-small hl rounded-md px-1"
        >
          {t('back')}
        </Link>
        <h1 className="t-title">{t('title')}</h1>
        <p className="text-muted">{t('lead')}</p>
      </div>
      {roleAllows(store.role, 'catalog.write') ? (
        <ImportWizard storeId={storeId} />
      ) : (
        <Alert tone="info" title={t('readOnly')} />
      )}
    </div>
  );
}
