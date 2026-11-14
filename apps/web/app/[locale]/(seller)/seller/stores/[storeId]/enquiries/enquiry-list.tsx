'use client';

import type { Enquiry, EnquiryStatus } from '@zewarhub/contracts';
import { CircleCheck, Mail, Phone, RotateCcw } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case, Figure } from '@/components/ui/content';
import { Alert, Badge } from '@/components/ui/feedback';
import { Link } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';
import { formatDate } from '@/lib/format';

/** Customers' questions, newest first. Contact details are shown only here, to the store. */
export function EnquiryList({
  storeId,
  initial,
  canMark,
}: {
  storeId: string;
  initial: Enquiry[];
  canMark: boolean;
}) {
  const t = useTranslations('enquiries');
  const locale = useLocale();
  const [items, setItems] = useState(initial);
  const mark = useApiAction();

  async function set(id: string, status: EnquiryStatus) {
    const done = await mark.run(() =>
      apiRequest(`/v1/stores/${storeId}/enquiries/${id}`, { method: 'PUT', body: { status } }).then(
        () => true,
      ),
    );
    if (done) setItems((list) => list.map((e) => (e.id === id ? { ...e, status } : e)));
  }

  return (
    <div className="flex flex-col gap-4">
      {mark.error ? <Alert tone="danger" title={t('failed')} /> : null}
      <ul className="flex flex-col gap-3">
        {items.map((e) => (
          <li key={e.id}>
            <Case gem={e.status === 'NEW' ? 'gold' : 'jade'} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{e.name}</p>
                  <p className="t-small text-muted">
                    <Link
                      href={`/seller/stores/${storeId}/products/${e.productId}`}
                      className="hl link"
                    >
                      {e.productTitle}
                    </Link>
                    {e.variantLabel ? ` · ${e.variantLabel}` : ''} ·{' '}
                    {formatDate(new Date(e.createdAt), locale)}
                  </p>
                </div>
                <Badge tone={e.status === 'NEW' ? 'warning' : 'success'}>
                  {t(`status.${e.status}`)}
                </Badge>
              </div>
              <p className="whitespace-pre-wrap">{e.message}</p>
              <div className="flex flex-wrap items-center gap-4">
                {e.email ? (
                  <a href={`mailto:${e.email}`} className="hl link inline-flex items-center gap-1">
                    <Mail aria-hidden className="size-4" />
                    <Figure>{e.email}</Figure>
                  </a>
                ) : null}
                {e.phone ? (
                  <a
                    href={`tel:${e.phone.replace(/[^+0-9]/g, '')}`}
                    className="hl link inline-flex items-center gap-1"
                  >
                    <Phone aria-hidden className="size-4" />
                    <Figure>{e.phone}</Figure>
                  </a>
                ) : null}
                {canMark ? (
                  <Button
                    variant={e.status === 'NEW' ? 'secondary' : 'ghost'}
                    size="sm"
                    className="ms-auto"
                    loading={mark.pending}
                    onClick={() => void set(e.id, e.status === 'NEW' ? 'HANDLED' : 'NEW')}
                  >
                    {e.status === 'NEW' ? (
                      <CircleCheck aria-hidden className="size-4" />
                    ) : (
                      <RotateCcw aria-hidden className="size-4" />
                    )}
                    {e.status === 'NEW' ? t('markHandled') : t('markNew')}
                  </Button>
                ) : null}
              </div>
            </Case>
          </li>
        ))}
      </ul>
    </div>
  );
}
