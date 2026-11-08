import { roleAllows, type FileSummary, type StoreSummary } from '@zewarhub/contracts';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { serverApi } from '@/lib/server-api';
import { DocumentsManager } from './documents-manager';

type Props = { params: Promise<{ storeId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('seller');
  return { title: t('documents') };
}

export default async function DocumentsPage({ params }: Props) {
  const { storeId } = await params;
  const [t, store] = await Promise.all([
    getTranslations('seller'),
    serverApi<StoreSummary>(`/v1/stores/${storeId}`),
  ]);
  const canRead = roleAllows(store.role, 'documents.read');
  const files = canRead ? await serverApi<FileSummary[]>(`/v1/stores/${storeId}/files`) : [];

  return (
    <>
      <div>
        <h1 className="t-title">{t('documentsTitle')}</h1>
        <p className="text-muted max-w-2xl">{t('documentsLead')}</p>
      </div>
      {canRead ? (
        <DocumentsManager
          storeId={storeId}
          files={files}
          canUpload={roleAllows(store.role, 'documents.manage')}
        />
      ) : (
        <p className="text-muted">{t('documentsNoAccess')}</p>
      )}
    </>
  );
}
