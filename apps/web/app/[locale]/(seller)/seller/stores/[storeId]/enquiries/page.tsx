import { roleAllows, type Enquiry, type StoreSummary } from '@zewarhub/contracts';
import { ExternalLink, MessagesSquare } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LinkButton } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/feedback';
import { serverApi } from '@/lib/server-api';
import { EnquiryList } from './enquiry-list';

type Props = { params: Promise<{ storeId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('enquiries');
  return { title: t('title') };
}

export default async function EnquiriesPage({ params }: Props) {
  const { storeId } = await params;
  const [t, store, enquiries] = await Promise.all([
    getTranslations('enquiries'),
    serverApi<StoreSummary>(`/v1/stores/${storeId}`),
    serverApi<Enquiry[]>(`/v1/stores/${storeId}/enquiries`),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="t-title">{t('title')}</h1>
          <p className="text-muted">{t('lead')}</p>
        </div>
        {store.status === 'APPROVED' ? (
          <LinkButton href={`/stores/${storeId}`} variant="secondary" size="sm">
            <ExternalLink aria-hidden className="size-4" />
            {t('viewPublic')}
          </LinkButton>
        ) : null}
      </div>
      {enquiries.length === 0 ? (
        <EmptyState icon={MessagesSquare} title={t('empty')} body={t('emptyBody')} />
      ) : (
        <EnquiryList
          storeId={storeId}
          initial={enquiries}
          canMark={roleAllows(store.role, 'store.update')}
        />
      )}
    </div>
  );
}
