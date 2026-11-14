import type { PublicProductCard } from '@zewarhub/contracts';
import { JewelArt } from '@/components/brand/brand';
import { Figure } from '@/components/ui/content';
import { Link } from '@/i18n/navigation';
import { rupees } from '@/lib/analytics';
import { formatMoney } from '@/lib/format';

const ART: Record<string, 'choker' | 'jhumka' | 'necklace'> = {
  FINE_JEWELLERY: 'choker',
  ARTIFICIAL_JEWELLERY: 'jhumka',
  HANDMADE_ART: 'necklace',
};

/** One product in a store's grid: its cover photo, name and lowest price. */
export function ProductCard({
  storeId,
  product,
  locale,
  fromLabel,
}: {
  storeId: string;
  product: PublicProductCard;
  locale: string;
  fromLabel: string;
}) {
  const title = locale === 'ur' && product.titleUr ? product.titleUr : product.titleEn;
  const alt = (locale === 'ur' ? product.image?.altUr : product.image?.altEn) ?? title;
  return (
    <Link
      href={`/stores/${storeId}/products/${product.id}`}
      className="hl group case flex h-full flex-col overflow-hidden p-0"
    >
      <div className="velvet aspect-square overflow-hidden">
        {product.image ? (
          // Signed storage links change every half hour, so the image optimiser cannot cache them.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.image.url}
            alt={alt}
            loading="lazy"
            className="size-full object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none"
          />
        ) : (
          <div className="flex size-full items-center justify-center p-8">
            <JewelArt kind={ART[product.productType] ?? 'choker'} className="max-w-28" />
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        <p className="font-medium break-words">{title}</p>
        {product.fromPriceMinor > 0 ? (
          <p className="text-muted t-small mt-auto">
            {fromLabel}{' '}
            <Figure className="text-ink font-semibold">
              {formatMoney(rupees(product.fromPriceMinor), locale)}
            </Figure>
          </p>
        ) : null}
      </div>
    </Link>
  );
}
