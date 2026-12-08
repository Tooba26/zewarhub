import type { PublicProduct, VerificationLevel } from '@zewarhub/contracts';
import {
  BadgeCheck,
  Flag,
  ShieldCheck,
  Store,
  UserRound,
  WandSparkles,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { buttonClasses, LinkButton } from '@/components/ui/button';
import { Breadcrumbs, Case, Figure } from '@/components/ui/content';
import { BusyNotice } from '@/components/public/busy-notice';
import { Badge, type Tone } from '@/components/ui/feedback';
import { rupees } from '@/lib/analytics';
import { formatDate, formatMoney } from '@/lib/format';
import { serverApi, ServerApiError } from '@/lib/server-api';
import { EnquiryForm } from './enquiry-form';
import { Gallery } from './gallery';
import { PurchasePanel } from './purchase-panel';

type Props = { params: Promise<{ storeId: string; productId: string }> };

/** Null when this address has read too fast; the page then shows a calm notice, not an error. */
async function load(storeId: string, productId: string): Promise<PublicProduct | null> {
  try {
    return await serverApi<PublicProduct>(`/v1/public/stores/${storeId}/products/${productId}`);
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 429) return null;
    if (error instanceof ServerApiError && (error.status === 404 || error.status === 400))
      notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { storeId, productId } = await params;
  const [product, locale] = await Promise.all([load(storeId, productId), getLocale()]);
  if (!product) return {};
  return { title: locale === 'ur' && product.titleUr ? product.titleUr : product.titleEn };
}

const LEVEL: Record<VerificationLevel, { tone: Tone; icon: LucideIcon }> = {
  SELLER_DECLARED: { tone: 'neutral', icon: UserRound },
  DOCUMENT_REVIEWED: { tone: 'info', icon: BadgeCheck },
  ISSUER_CONFIRMED: { tone: 'success', icon: ShieldCheck },
};

/** A published product: read-only, with a way to ask the store about it (P1). */
export default async function PublicProductPage({ params }: Props) {
  const { storeId, productId } = await params;
  const [product, t, certs, catalog, locale] = await Promise.all([
    load(storeId, productId),
    getTranslations('storefront'),
    getTranslations('certificates'),
    getTranslations('catalog'),
    getLocale(),
  ]);
  if (!product) return <BusyNotice />;
  const ur = locale === 'ur';
  const tryOn = await getTranslations('tryOn');
  const title = ur && product.titleUr ? product.titleUr : product.titleEn;
  const description = ur && product.descriptionUr ? product.descriptionUr : product.descriptionEn;
  const money = (minor: number) => formatMoney(rupees(minor), locale);
  const d = product.details;
  const facts: [string, string][] = [
    ...(product.category
      ? [
          [t('category'), ur ? product.category.nameUr : product.category.nameEn] as [
            string,
            string,
          ],
        ]
      : []),
    ...(d.metal ? [[t('metal'), catalog(`metals.${d.metal}` as never)] as [string, string]] : []),
    ...(d.fineness ? [[t('purity'), `${String(d.fineness)}/1000`] as [string, string]] : []),
    ...(d.hallmark ? [[t('hallmark'), d.hallmark] as [string, string]] : []),
    ...(d.gemstones.length
      ? [
          [
            t('stones'),
            d.gemstones
              .map(
                (g) =>
                  `${g.kind} × ${String(g.count)}${g.carats ? ` (${String(g.carats)} ct)` : ''}`,
              )
              .join(', '),
          ] as [string, string],
        ]
      : []),
    ...(d.plating
      ? [[t('plating'), catalog(`platings.${d.plating}` as never)] as [string, string]]
      : []),
    ...(d.baseMaterial
      ? [
          [t('baseMaterial'), catalog(`baseMaterials.${d.baseMaterial}` as never)] as [
            string,
            string,
          ],
        ]
      : []),
    ...(d.stones ? [[t('stones'), d.stones] as [string, string]] : []),
    ...(d.material ? [[t('material'), d.material] as [string, string]] : []),
    ...(d.maker ? [[t('maker'), d.maker] as [string, string]] : []),
    ...(d.technique ? [[t('technique'), d.technique] as [string, string]] : []),
  ];

  return (
    <main
      id="content"
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6"
    >
      <Breadcrumbs
        label={t('breadcrumb')}
        items={[{ label: product.store.name, href: `/stores/${storeId}` }, { label: title }]}
      />
      <div className="grid gap-8 lg:grid-cols-2">
        {product.media.length > 0 ? (
          <Gallery media={product.media} title={title} locale={locale} />
        ) : null}
        <div className="flex flex-col gap-5">
          <div>
            <h1 className="t-title break-words">{title}</h1>
            <p className="text-muted mt-1">
              <Store aria-hidden className="me-1 inline size-4" />
              {product.store.name}
              {product.store.trustScore !== null ? (
                <>
                  {' · '}
                  {t('trustShort', { score: product.store.trustScore })}
                </>
              ) : null}
            </p>
          </div>

          <ul className="flex flex-col gap-2" aria-label={t('variantsLabel')}>
            {product.variants.map((v, i) => (
              <li
                key={v.id}
                className="bg-sunken flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3"
              >
                <span>
                  {[v.label, v.size].filter(Boolean).join(' · ') ||
                    (product.variants.length > 1 ? t('variantN', { n: i + 1 }) : t('price'))}
                  {v.netWeightMg ? (
                    <span className="t-small text-muted">
                      {' · '}
                      <Figure>{(v.netWeightMg / 1000).toFixed(3)}</Figure> g
                    </span>
                  ) : null}
                </span>
                <span className="flex items-center gap-2">
                  <Figure className="text-lg font-semibold">{money(v.priceMinor)}</Figure>
                  <Badge tone={v.inStock ? 'success' : 'neutral'}>
                    {v.inStock ? t('inStock') : t('outOfStock')}
                  </Badge>
                </span>
                {v.ratePriced && v.rateDate ? (
                  <span className="t-small text-muted basis-full">
                    {t('ratePriced', { date: formatDate(new Date(v.rateDate), locale) })}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>

          <PurchasePanel storeId={storeId} productId={productId} variants={product.variants} />

          {product.tryOn ? (
            <div>
              {/* A full page load: the try-on page has its own camera and model permissions. */}
              <a
                href={`/${locale}/try-on?items=${storeId}:${productId}`}
                className={buttonClasses('secondary')}
              >
                <WandSparkles aria-hidden className="size-4" />
                {tryOn('tryThis')}
              </a>
            </div>
          ) : null}

          {description ? <p className="whitespace-pre-wrap">{description}</p> : null}

          {facts.length > 0 ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}

          {product.verifications.length > 0 ? (
            <section aria-labelledby="certs-heading" className="flex flex-col gap-2">
              <h2 id="certs-heading" className="t-heading">
                {certs('title')}
              </h2>
              <ul className="flex flex-col gap-2">
                {product.verifications.map((v) => {
                  const level = LEVEL[v.level];
                  return (
                    <li key={`${v.kind}-${v.number}`} className="flex flex-wrap items-center gap-2">
                      <span>
                        {certs(`kinds.${v.kind}`)}: {v.issuer} · <Figure>{v.number}</Figure>
                      </span>
                      <Badge tone={level.tone} icon={level.icon}>
                        {certs(`levels.${v.level}`)}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
              <p className="t-small text-muted">{certs('disclaimer')}</p>
            </section>
          ) : null}

          {product.media.some((m) => m.aiDisclosure !== 'NOT_AI') ? (
            <p className="t-small text-muted">{t('aiNote')}</p>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <EnquiryForm
          storeId={storeId}
          productId={productId}
          variants={product.variants}
          siteKey={process.env['TURNSTILE_SITE_KEY'] ?? null}
        />
        <Case gem="emerald" className="flex flex-col items-start gap-3 self-start">
          <h2 className="t-heading">{product.store.name}</h2>
          <p className="text-muted">{t('storeLead')}</p>
          <LinkButton href={`/stores/${storeId}`} variant="secondary" size="sm">
            <Store aria-hidden className="size-4" />
            {t('visitStore')}
          </LinkButton>
          <LinkButton href={`/stores/${storeId}/report`} variant="ghost" size="sm">
            <Flag aria-hidden className="size-4" />
            {t('report')}
          </LinkButton>
        </Case>
      </div>
    </main>
  );
}
