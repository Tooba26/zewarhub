import type { StoreSummary } from '@zewarhub/contracts';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { Breadcrumbs } from '@/components/ui/content';
import { StatusBadge } from '@/components/ui/feedback';
import { STATUS_KEYS } from '@/lib/store-status';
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
      <div className="flex flex-wrap items-center gap-3">
        <p className="t-heading">{store.name}</p>
        <StatusBadge status={STATUS_KEYS[store.status]}>
          {t(`status.${STATUS_KEYS[store.status]}`)}
        </StatusBadge>
      </div>
      <StoreTabs
        storeId={storeId}
        label={t('storeNav')}
        tabs={
          store.role === 'OWNER'
            ? [
                { key: 'products', label: t('products') },
                { key: 'application', label: t('application') },
                { key: 'team', label: t('team') },
                { key: 'documents', label: t('documents') },
              ]
            : [
                { key: 'products', label: t('products') },
                { key: 'team', label: t('team') },
              ]
        }
      />
      {children}
    </>
  );
}
