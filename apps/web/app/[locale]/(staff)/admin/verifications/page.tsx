import type { VerificationRecord } from '@zewarhub/contracts';
import { BadgeCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Case, Figure } from '@/components/ui/content';
import { EmptyState } from '@/components/ui/feedback';
import { formatDate } from '@/lib/format';
import { serverApi } from '@/lib/server-api';
import { VerificationActions } from './verification-actions';

type QueueItem = VerificationRecord & {
  storeId: string;
  storeName: string;
  productTitle: string;
  fileId: string;
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('verifications');
  return { title: t('title') };
}

/**
 * Certificates and hallmarks with a document, waiting for staff. Pakistan has no mandatory
 * hallmarking, so the screen records exactly what staff checked, never a plain "verified".
 */
export default async function VerificationsPage() {
  const [t, locale, queue] = await Promise.all([
    getTranslations('verifications'),
    getLocale(),
    serverApi<QueueItem[]>('/v1/admin/verifications'),
  ]);

  return (
    <>
      <div>
        <h1 className="t-title">{t('title')}</h1>
        <p className="text-muted max-w-2xl">{t('lead')}</p>
      </div>
      {queue.length === 0 ? (
        <EmptyState icon={BadgeCheck} title={t('empty')} body={t('emptyBody')} />
      ) : (
        <ul className="grid gap-4 xl:grid-cols-2">
          {queue.map((item) => (
            <li key={item.id}>
              <Case gem="gold" className="flex h-full flex-col gap-4">
                <div>
                  <p className="t-small text-muted">
                    {item.storeName} · {item.productTitle}
                  </p>
                  <h2 className="t-heading">
                    {t(`kinds.${item.kind}`)}: {item.issuer}
                  </h2>
                  <dl className="t-small mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                    <dt className="text-muted">{t('number')}</dt>
                    <dd>
                      <Figure>{item.number}</Figure>
                    </dd>
                    <dt className="text-muted">{t('issuedOn')}</dt>
                    <dd>
                      {item.issuedOn
                        ? formatDate(new Date(`${item.issuedOn}T00:00:00Z`), locale)
                        : '–'}
                    </dd>
                    <dt className="text-muted">{t('added')}</dt>
                    <dd>{formatDate(new Date(item.createdAt), locale)}</dd>
                  </dl>
                </div>
                <VerificationActions id={item.id} storeId={item.storeId} fileId={item.fileId} />
              </Case>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
