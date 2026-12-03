'use client';

import type { FeedItem, MarketplaceFeed, StoreType } from '@zewarhub/contracts';
import { Gem } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ProductCard } from '@/components/public/product-card';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/feedback';
import { apiRequest } from '@/lib/api-client';

/** Where the seller invitation sits in the grid: after this many pieces. */
const BAND_AFTER = 8;

/**
 * The pieces, loaded a page at a time as the visitor scrolls. The button does the same for
 * keyboards and screen readers, and when the browser cannot watch the scroll position.
 */
export function FeedGrid({
  initial,
  type,
  band,
}: {
  initial: MarketplaceFeed | null;
  type: StoreType | null;
  band: ReactNode;
}) {
  const t = useTranslations('shop');
  const front = useTranslations('storefront');
  const locale = useLocale();
  const [items, setItems] = useState<FeedItem[]>(initial?.items ?? []);
  const [cursor, setCursor] = useState<string | null>(initial?.nextCursor ?? null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(initial === null);
  const sentinel = useRef<HTMLDivElement>(null);

  const load = useCallback(
    async (from: string | null) => {
      setLoading(true);
      setFailed(false);
      try {
        const params = new URLSearchParams();
        if (from) params.set('cursor', from);
        if (type) params.set('type', type);
        const query = params.toString();
        const page = await apiRequest<MarketplaceFeed>(
          `/v1/public/feed${query ? `?${query}` : ''}`,
        );
        setItems((list) => (from ? [...list, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch {
        setFailed(true);
      } finally {
        setLoading(false);
      }
    },
    [type],
  );

  useEffect(() => {
    const target = sentinel.current;
    if (!target || !cursor || loading || failed) return;
    if (!('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void load(cursor);
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(target);
    return () => {
      observer.disconnect();
    };
  }, [cursor, loading, failed, load]);

  if (items.length === 0 && !loading) {
    return failed ? (
      <EmptyState
        icon={Gem}
        title={t('feedFailed')}
        body={t('feedFailedBody')}
        action={
          <Button variant="secondary" onClick={() => void load(null)}>
            {t('tryAgain')}
          </Button>
        }
      />
    ) : (
      <div className="flex flex-col gap-6">
        <EmptyState icon={Gem} title={t('emptyTitle')} body={t('emptyBody')} />
        {band}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
        {items.map((item, index) => (
          <Fragment key={item.id}>
            <li className="flex flex-col gap-1">
              <ProductCard
                storeId={item.storeId}
                product={item}
                locale={locale}
                fromLabel={front('from')}
              />
              <p className="t-small text-muted truncate px-1">{item.storeName}</p>
            </li>
            {index === BAND_AFTER - 1 ? <li className="col-span-full">{band}</li> : null}
          </Fragment>
        ))}
      </ul>
      <div ref={sentinel} aria-hidden />
      <p role="status" className="sr-only">
        {loading ? t('loading') : ''}
      </p>
      {cursor ? (
        <Button
          variant="secondary"
          className="self-center"
          loading={loading}
          onClick={() => void load(cursor)}
        >
          {t('showMore')}
        </Button>
      ) : (
        <p className="text-muted self-center">{t('endOfFeed')}</p>
      )}
      {failed && items.length > 0 ? (
        <p role="alert" className="text-danger self-center">
          {t('feedFailed')}
        </p>
      ) : null}
    </div>
  );
}
