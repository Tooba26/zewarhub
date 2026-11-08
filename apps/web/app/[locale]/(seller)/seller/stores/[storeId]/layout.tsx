import type { StoreSummary } from '@zewarhub/contracts';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { Breadcrumbs } from '@/components/ui/content';
import { serverApi, ServerApiError } from '@/lib/server-api';
import { StoreTabs } from './store-tabs';

type Props = { children: ReactNode; params: Promise<{ storeId: string }> };

/** Every store page shares one header with its sections, each one click away. */
export default async function StoreLayout({ children, params }: Props) {
  const { storeId } = await params;
  const t = await getTranslations('seller');
  let store: StoreSummary;
  try {
    store = await serverApi<StoreSummary>(`/v1/stores/${storeId}`);
  } catch (error) {
    // The API answers 404 for stores the visitor does not belong to, and so does this page.
    if (error instanceof ServerApiError && error.status === 404) notFound();
    throw error;
  }

  return (
    <>
      <Breadcrumbs
        label={t('breadcrumb')}
        items={[{ label: t('navOverview'), href: '/seller' }, { label: store.name }]}
      />
      <StoreTabs
        storeId={storeId}
        label={t('storeNav')}
        tabs={[
          { key: 'team', label: t('team') },
          ...(store.role === 'OWNER' ? [{ key: 'documents' as const, label: t('documents') }] : []),
        ]}
      />
      {children}
    </>
  );
}
