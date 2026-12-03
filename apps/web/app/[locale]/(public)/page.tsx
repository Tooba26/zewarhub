import { STORE_TYPES, type MarketplaceFeed, type StoreType } from '@zewarhub/contracts';
import {
  ArrowRight,
  BadgeCheck,
  Coins,
  Gem,
  ShieldCheck,
  Sparkles,
  Store,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { CSSProperties } from 'react';
import { Rosette } from '@/components/brand/brand';
import { Reveal } from '@/components/motion/motion';
import { LinkButton } from '@/components/ui/button';
import { GemChip } from '@/components/ui/content';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/cn';
import { serverApi, ServerApiError } from '@/lib/server-api';
import { FeedGrid } from './feed-grid';

const delay = (ms: number) => ({ '--rise-delay': `${String(ms)}ms` }) as CSSProperties;

const promises = [
  { icon: ShieldCheck, key: 'promiseChecked' },
  { icon: Coins, key: 'promiseRates' },
  { icon: BadgeCheck, key: 'promiseHonest' },
] as const satisfies readonly { icon: LucideIcon; key: string }[];

const sellerHooks = [
  'hookVerified',
  'hookAi',
  'hookRates',
  'hookInsights',
  'hookLanguages',
  'hookReach',
] as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('shop');
  return { title: { absolute: t('metaTitle') } };
}

async function loadFeed(type: StoreType | undefined): Promise<MarketplaceFeed | null> {
  try {
    return await serverApi<MarketplaceFeed>(`/v1/public/feed${type ? `?type=${type}` : ''}`);
  } catch (error) {
    // Busy or briefly unavailable: the page still shows, and the grid can try again.
    if (error instanceof ServerApiError) return null;
    throw error;
  }
}

/** The seller invitation, shown between rows of pieces and again at the end. */
async function SellerBand({ compact = false }: { compact?: boolean }) {
  const t = await getTranslations('shop');
  return (
    <div className={cn('hero overflow-hidden rounded-2xl', compact ? 'p-6' : 'p-8 md:p-12')}>
      <div aria-hidden className="lattice-gold absolute inset-0" />
      <div className="relative flex flex-col items-start gap-4">
        <p className="font-semibold text-[#e6cb85]">{t('sellerEyebrow')}</p>
        <p className={compact ? 't-heading' : 't-title'}>{t('sellerTitle')}</p>
        <p className="max-w-2xl text-[#cfe0d8]">{t('sellerBody')}</p>
        <ul className="flex flex-wrap gap-2" aria-label={t('sellerHooksLabel')}>
          {sellerHooks.map((hook) => (
            <li
              key={hook}
              className="rounded-full border border-[#e6cb85]/40 px-3 py-1 text-sm text-[#f4e7c3]"
            >
              {t(hook)}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3">
          <LinkButton href="/sell">
            <Store aria-hidden className="size-4" />
            {t('sellerAction')}
            <ArrowRight aria-hidden className="mirror-rtl size-4" />
          </LinkButton>
          {compact ? null : (
            <LinkButton href="/sell/sign-up" variant="glass">
              {t('sellerSecondary')}
            </LinkButton>
          )}
        </div>
      </div>
    </div>
  );
}

type Props = { searchParams: Promise<{ type?: string }> };

/** The buyer home page: browse pieces from every checked store, no account needed. */
export default async function ShopPage({ searchParams }: Props) {
  const { type: rawType } = await searchParams;
  const type = STORE_TYPES.find((s) => s === rawType);
  const [t, home, feed] = await Promise.all([
    getTranslations('shop'),
    getTranslations('home'),
    loadFeed(type),
  ]);

  const filters: { href: string; label: string; active: boolean }[] = [
    { href: '/#shop', label: t('filterAll'), active: !type },
    ...STORE_TYPES.map((s) => ({
      href: `/?type=${s}#shop`,
      label: t(`filter.${s}`),
      active: type === s,
    })),
  ];

  return (
    <main id="content" className="flex-1">
      <section className="hero">
        <div aria-hidden className="lattice-gold absolute inset-0" />
        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.3fr_1fr] md:py-20">
          <div className="flex flex-col items-start gap-6">
            <p className="rise font-semibold text-[#e6cb85]">{t('eyebrow')}</p>
            <h1 className="t-display rise" style={delay(80)}>
              {home('titleLead')} <span className="foil-text">{home('titleFoil')}</span>
            </h1>
            <p className="t-lead rise max-w-xl text-[#cfe0d8]" style={delay(160)}>
              {t('lead')}
            </p>
            <div className="rise flex flex-wrap gap-3" style={delay(240)}>
              <LinkButton href="/#shop">
                <Gem aria-hidden className="size-4" />
                {t('ctaShop')}
              </LinkButton>
              <LinkButton href="/sell" variant="glass">
                <Sparkles aria-hidden className="size-4" />
                {t('ctaSell')}
              </LinkButton>
            </div>
          </div>
          <div className="rise mx-auto hidden w-full max-w-xs md:block" style={delay(200)}>
            <Rosette className="w-full drop-shadow-[0_0_30px_rgb(207_166_79/0.35)]" />
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 pt-10 sm:px-6">
        <ul className="grid gap-4 md:grid-cols-3">
          {promises.map(({ icon, key }, index) => (
            <li key={key}>
              <Reveal index={index} className="flex h-full items-start gap-3">
                <GemChip icon={icon} />
                <div>
                  <p className="font-semibold">{t(`${key}Title`)}</p>
                  <p className="text-muted t-small">{t(`${key}Body`)}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
      </section>

      <section
        id="shop"
        aria-labelledby="shop-heading"
        className="mx-auto flex w-full max-w-6xl scroll-mt-24 flex-col gap-6 px-4 py-12 sm:px-6"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">{t('shopEyebrow')}</p>
            <h2 id="shop-heading" className="t-title mt-1">
              {t('shopTitle')}
            </h2>
          </div>
          <nav aria-label={t('filterLabel')} className="flex flex-wrap gap-2">
            {filters.map((f) => (
              <Link
                key={f.href}
                href={f.href}
                aria-current={f.active ? 'page' : undefined}
                className={cn(
                  'hl inline-flex min-h-11 items-center rounded-full border px-4',
                  f.active ? 'border-accent bg-accent/10 font-semibold' : 'border-rule',
                )}
              >
                {f.label}
              </Link>
            ))}
          </nav>
        </div>
        <FeedGrid
          key={type ?? 'all'}
          initial={feed}
          type={type ?? null}
          band={<SellerBand compact />}
        />
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
        <Reveal>
          <SellerBand />
        </Reveal>
      </section>
    </main>
  );
}
