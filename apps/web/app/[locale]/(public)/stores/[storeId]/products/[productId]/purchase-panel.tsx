'use client';

import type { PublicProduct } from '@zewarhub/contracts';
import { ShoppingBag, Zap } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { rupees } from '@/lib/analytics';
import { ApiError, apiRequest } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { SaveButton } from './save-button';

type Intent = 'cart' | 'buy';

/**
 * Add to cart and Buy now. Anyone can browse; these need an account. A signed-out visitor is
 * sent to sign in (or create an account) and brought back here, and what they pressed is then
 * done for them, so the choice is not lost on the way.
 */
export function PurchasePanel({
  storeId,
  productId,
  variants,
}: {
  storeId: string;
  productId: string;
  variants: PublicProduct['variants'];
}) {
  const t = useTranslations('storefront');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { pending, error, setError, run } = useApiAction();
  const firstInStock = variants.find((v) => v.inStock) ?? variants[0];
  // Back from signing in, the option chosen before leaving is chosen again.
  const [variantId, setVariantId] = useState(() => {
    const returning = params.get('variant');
    return variants.some((v) => v.id === returning) ? (returning ?? '') : (firstInStock?.id ?? '');
  });
  const [added, setAdded] = useState(false);
  const resumed = useRef(false);
  const chosen = variants.find((v) => v.id === variantId);
  const soldOut = !chosen?.inStock;

  async function act(intent: Intent, variant: string) {
    setAdded(false);
    const done = await run(async () => {
      try {
        await apiRequest('/v1/me/cart', { body: { storeId, productId, variantId: variant } });
        return true;
      } catch (caught) {
        if (caught instanceof ApiError && caught.code === 'UNAUTHENTICATED') {
          const back = `/${locale}${pathname}?intent=${intent}&variant=${variant}`;
          router.push(`/sign-in?next=${encodeURIComponent(back)}`);
          return false;
        }
        throw caught;
      }
    });
    if (done === false) setError(null);
    if (!done) return;
    if (intent === 'buy') router.push('/account/cart');
    else setAdded(true);
  }

  // Back from signing in: finish what the visitor pressed, once, then tidy the address.
  useEffect(() => {
    if (resumed.current) return;
    const intent = params.get('intent');
    const variant = params.get('variant');
    if ((intent !== 'cart' && intent !== 'buy') || !variant) return;
    if (!variants.some((v) => v.id === variant)) return;
    resumed.current = true;
    router.replace(pathname, { scroll: false });
    // After this render, as a request to the API rather than a state change of its own.
    void Promise.resolve().then(() => act(intent, variant));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on arrival
  }, []);

  return (
    <div className="bg-sunken flex flex-col gap-4 rounded-2xl p-4">
      {variants.length > 1 ? (
        <SelectField
          label={t('chooseOption')}
          value={variantId}
          onChange={(e) => {
            setVariantId(e.target.value);
            setAdded(false);
          }}
        >
          {variants.map((v, i) => (
            <option key={v.id} value={v.id}>
              {[v.label, v.size].filter(Boolean).join(' · ') || t('variantN', { n: i + 1 })}
              {' — '}
              {formatMoney(rupees(v.priceMinor), locale)}
              {v.inStock ? '' : ` (${t('outOfStock')})`}
            </option>
          ))}
        </SelectField>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button
          loading={pending}
          disabled={soldOut}
          onClick={() => void act('buy', variantId)}
          className="flex-1"
        >
          <Zap aria-hidden className="size-4" />
          {t('buyNow')}
        </Button>
        <Button
          variant="secondary"
          loading={pending}
          disabled={soldOut}
          onClick={() => void act('cart', variantId)}
          className="flex-1"
        >
          <ShoppingBag aria-hidden className="size-4" />
          {t('addToCart')}
        </Button>
      </div>
      {soldOut ? <p className="text-muted t-small">{t('soldOutNote')}</p> : null}
      {added ? (
        <p role="status" className="flex flex-wrap items-center gap-2">
          {t('addedToCart')}
          <Link href="/account/cart" className="hl link px-1">
            {t('viewCart')}
          </Link>
        </p>
      ) : null}
      <FormError code={error} />
      <SaveButton storeId={storeId} productId={productId} />
    </div>
  );
}
