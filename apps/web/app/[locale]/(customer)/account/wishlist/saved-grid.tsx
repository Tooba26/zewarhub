'use client';

import type { SavedProduct } from '@zewarhub/contracts';
import { Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { ProductCard } from '@/components/public/product-card';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api-client';

/** Saved pieces, each with a remove button. Pieces no longer on sale stay until removed. */
export function SavedGrid({ initial }: { initial: SavedProduct[] }) {
  const t = useTranslations('account');
  const front = useTranslations('storefront');
  const locale = useLocale();
  const [items, setItems] = useState(initial);
  const { pending, error, run } = useApiAction();

  async function remove(productId: string) {
    const done = await run(() =>
      apiRequest(`/v1/me/wishlist/${productId}`, { method: 'DELETE' }).then(() => true),
    );
    if (done) setItems((list) => list.filter((i) => i.productId !== productId));
  }

  return (
    <div className="flex flex-col gap-4">
      <FormError code={error} />
      <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
        {items.map((item) => (
          <li key={item.productId} className="flex flex-col gap-2">
            {item.product ? (
              <ProductCard
                storeId={item.storeId}
                product={item.product}
                locale={locale}
                fromLabel={front('from')}
              />
            ) : (
              <div className="case text-muted flex aspect-square items-center justify-center p-4 text-center">
                {t('offSale')}
              </div>
            )}
            {item.storeName ? <p className="t-small text-muted">{item.storeName}</p> : null}
            <Button
              variant="ghost"
              size="sm"
              loading={pending}
              onClick={() => void remove(item.productId)}
            >
              <Trash2 aria-hidden className="size-4" />
              {t('remove')}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
