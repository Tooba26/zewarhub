import {
  ArrowRight,
  BadgeCheck,
  ChartNoAxesCombined,
  Coins,
  Languages,
  MessagesSquare,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { useTranslations } from 'next-intl';
import type { CSSProperties } from 'react';
import { JewelArt, Rosette } from '@/components/brand/brand';
import { Reveal } from '@/components/motion/motion';
import { LinkButton } from '@/components/ui/button';
import { Case, GemChip } from '@/components/ui/content';
import { Link } from '@/i18n/navigation';

const delay = (ms: number) => ({ '--rise-delay': `${String(ms)}ms` }) as CSSProperties;

const stores = [
  { art: 'choker', gem: 'gold', title: 'fineTitle', body: 'fineShort' },
  { art: 'jhumka', gem: 'ruby', title: 'artificialTitle', body: 'artificialShort' },
  { art: 'necklace', gem: 'emerald', title: 'artifactsTitle', body: 'artifactsShort' },
] as const;

const perks = [
  { icon: BadgeCheck, key: 'perkVerified' },
  { icon: Sparkles, key: 'perkAi' },
  { icon: Coins, key: 'perkRates' },
  { icon: ChartNoAxesCombined, key: 'perkInsights' },
  { icon: Languages, key: 'perkLanguages' },
  { icon: MessagesSquare, key: 'perkBuyers' },
] as const satisfies readonly { icon: LucideIcon; key: string }[];

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('sell');
  return { title: t('metaTitle') };
}

/** The seller's landing page: what selling on ZewarHub offers, and how stores are reviewed. */
export default function SellPage() {
  const t = useTranslations('home');
  const sell = useTranslations('sell');

  return (
    <main id="content" className="flex-1">
      <section className="hero">
        <div aria-hidden className="lattice-gold absolute inset-0" />
        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.15fr_1fr] md:py-24">
          <div className="flex flex-col items-start gap-6">
            <p className="rise font-semibold text-[#e6cb85]">{sell('eyebrow')}</p>
            <h1 className="t-display rise" style={delay(80)}>
              {sell('titleLead')} <span className="foil-text">{sell('titleFoil')}</span>
            </h1>
            <p className="t-lead rise max-w-xl text-[#cfe0d8]" style={delay(160)}>
              {sell('lead')}
            </p>
            <div className="rise flex flex-wrap gap-3" style={delay(240)}>
              <LinkButton href="/sell/sign-up">
                {t('ctaApply')}
                <ArrowRight aria-hidden className="mirror-rtl size-4" />
              </LinkButton>
              <LinkButton href="/sell/sign-in" variant="glass">
                {sell('signIn')}
              </LinkButton>
            </div>
          </div>
          <div className="rise mx-auto w-full max-w-xs md:max-w-md" style={delay(200)}>
            <Rosette className="w-full drop-shadow-[0_0_30px_rgb(207_166_79/0.35)]" />
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 pt-16 sm:px-6 md:pt-20">
        <Reveal>
          <p className="eyebrow">{sell('perksEyebrow')}</p>
          <h2 className="t-title mt-2 max-w-2xl">{sell('perksTitle')}</h2>
        </Reveal>
        <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {perks.map(({ icon, key }, index) => (
            <li key={key} className="h-full">
              <Reveal index={index} className="h-full">
                <Case className="flex h-full flex-col gap-3">
                  <GemChip icon={icon} />
                  <h3 className="t-heading">{sell(`${key}Title`)}</h3>
                  <p className="text-muted">{sell(`${key}Body`)}</p>
                </Case>
              </Reveal>
            </li>
          ))}
        </ul>
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 md:py-20">
        <Reveal>
          <p className="eyebrow">{t('storesEyebrow')}</p>
          <h2 className="t-title mt-2 max-w-2xl">{t('storesTitle')}</h2>
        </Reveal>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {stores.map(({ art, gem, title, body }, index) => (
            <Reveal key={title} index={index} className="h-full">
              <Link href="/stores" className="block h-full rounded-xl">
                <Case sheen gem={gem} className="flex h-full flex-col p-0">
                  <div className="velvet flex justify-center p-6">
                    <JewelArt kind={art} className="max-w-40" />
                  </div>
                  <div className="p-6">
                    <h3 className="t-heading">{t(title)}</h3>
                    <p className="text-muted mt-1">{t(body)}</p>
                  </div>
                </Case>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="hero">
        <Reveal className="relative mx-auto flex w-full max-w-4xl flex-col items-center gap-5 px-4 py-20 text-center sm:px-6">
          <p className="t-title">{t('promise')}</p>
          <p className="text-[#cfe0d8]">{t('promiseNote')}</p>
          <LinkButton href="/how-it-works" variant="glass">
            {t('ctaReview')}
          </LinkButton>
        </Reveal>
      </section>
    </main>
  );
}
