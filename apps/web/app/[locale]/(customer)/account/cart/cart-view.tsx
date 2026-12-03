'use client';

import { MAX_CART_QUANTITY, type Cart } from '@zewarhub/contracts';
import { Lock, ShoppingBag, Store, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button, LinkButton } from '@/components/ui/button';
import { Case, Figure } from '@/components/ui/content';
import { Alert, Badge, EmptyState } from '@/components/ui/feedback';
import { Link } from '@/i18n/navigation';
import { rupees } from '@/lib/analytics';
import { apiRequest } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';

/**
 * The cart, one section per store, as checkout will split it. Prices are today's; checkout (coming
 * with payments) fixes them and holds the stock.
 */
export function CartView({ initial }: { initial: Cart }) {
  const t = useTranslations('cart');
  const locale = useLocale();
  const [cart, setCart] = useState(initial);
  const { pending, error, run } = useApiAction();
  const money = (minor: number) => formatMoney(rupees(minor), locale);

  async function change(action: () => Promise<unknown>) {
    const next = await run(async () => {
      await action();
      return apiRequest<Cart>('/v1/me/cart');
    });
    if (next) setCart(next);
  }

  if (cart.stores.length === 0) {
    return (
      <EmptyState
        icon={ShoppingBag}
        title={t('empty')}
        body={t('emptyBody')}
        action={
          <LinkButton href="/" variant="secondary" size="sm">
            {t('startShopping')}
          </LinkButton>
        }
      />
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
      <div className="flex flex-col gap-5">
        <FormError code={error} />
        {cart.stores.map((group) => (
          <Case key={group.storeId} className="flex flex-col gap-4">
            <h2 className="t-heading flex items-center gap-2">
              <Store aria-hidden className="size-5" />
              {group.storeName ?? t('unknownStore')}
            </h2>
            <ul className="flex flex-col divide-y divide-rule">
              {group.lines.map((line) => {
                const title =
                  (locale === 'ur' ? line.product?.titleUr : null) ?? line.product?.titleEn ?? '';
                return (
                  <li key={line.variantId} className="flex flex-wrap items-center gap-4 py-3">
                    <div className="velvet size-20 shrink-0 overflow-hidden rounded-lg">
                      {line.product?.image ? (
                        // eslint-disable-next-line @next/next/no-img-element -- signed links change often
                        <img
                          src={line.product.image.url}
                          alt=""
                          className="size-full object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      {line.product ? (
                        <Link
                          href={`/stores/${line.storeId}/products/${line.productId}`}
                          className="hl link font-medium break-words"
                        >
                          {title}
                        </Link>
                      ) : (
                        <p className="text-muted">{t('offSale')}</p>
                      )}
                      {line.variantLabel ? (
                        <p className="t-small text-muted">{line.variantLabel}</p>
                      ) : null}
                      {line.product && !line.inStock ? (
                        <Badge tone="warning">{t('soldOut')}</Badge>
                      ) : null}
                      <p className="mt-1">
                        <Figure className="font-semibold">{money(line.unitPriceMinor)}</Figure>
                      </p>
                    </div>
                    <label className="flex items-center gap-2">
                      <span className="t-small text-muted">{t('quantity')}</span>
                      <select
                        className="border-rule bg-surface min-h-11 rounded-lg border px-2"
                        value={line.quantity}
                        disabled={pending || !line.available}
                        onChange={(e) => {
                          const quantity = Number(e.target.value);
                          void change(() =>
                            apiRequest(`/v1/me/cart/${line.variantId}`, {
                              method: 'PUT',
                              body: { quantity },
                            }),
                          );
                        }}
                      >
                        {Array.from({ length: MAX_CART_QUANTITY }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={pending}
                      aria-label={t('removeNamed', { name: title || t('offSale') })}
                      onClick={() =>
                        void change(() =>
                          apiRequest(`/v1/me/cart/${line.variantId}`, { method: 'DELETE' }),
                        )
                      }
                    >
                      <Trash2 aria-hidden className="size-4" />
                      {t('remove')}
                    </Button>
                  </li>
                );
              })}
            </ul>
            <p className="self-end">
              {t('storeSubtotal')}{' '}
              <Figure className="font-semibold">{money(group.subtotalMinor)}</Figure>
            </p>
          </Case>
        ))}
      </div>

      <Case gem="gold" className="flex flex-col gap-4 lg:sticky lg:top-24">
        <h2 className="t-heading">{t('summary')}</h2>
        <p className="flex justify-between gap-2">
          <span>{t('items', { count: cart.itemCount })}</span>
          <Figure className="text-lg font-semibold">{money(cart.totalMinor)}</Figure>
        </p>
        <Button disabled>
          <Lock aria-hidden className="size-4" />
          {t('checkout')}
        </Button>
        <Alert tone="info" title={t('checkoutSoon')}>
          {t('checkoutSoonBody')}
        </Alert>
      </Case>
    </div>
  );
}
