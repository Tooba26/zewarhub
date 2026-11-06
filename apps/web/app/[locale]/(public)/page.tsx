import { Gem, Palette, Sparkles, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Rosette } from '@/components/brand/brand';
import { Reveal } from '@/components/motion/motion';
import { buttonClasses, LinkButton } from '@/components/ui/button';
import { Case, Figure, Ornament } from '@/components/ui/content';
import { isDesignGalleryEnabled } from '@/lib/design-gallery';

const stores: {
  icon: LucideIcon;
  title: 'fineTitle' | 'artificialTitle' | 'artifactsTitle';
  body: 'fineBody' | 'artificialBody' | 'artifactsBody';
}[] = [
  { icon: Gem, title: 'fineTitle', body: 'fineBody' },
  { icon: Sparkles, title: 'artificialTitle', body: 'artificialBody' },
  { icon: Palette, title: 'artifactsTitle', body: 'artifactsBody' },
];

const steps = [
  { title: 'stepApplyTitle', body: 'stepApplyBody' },
  { title: 'stepCheckTitle', body: 'stepCheckBody' },
  { title: 'stepDecideTitle', body: 'stepDecideBody' },
] as const;

export default function HomePage() {
  const t = useTranslations('home');
  const galleryEnabled = isDesignGalleryEnabled(process.env);

  return (
    <main id="content" className="flex-1">
      <section className="relative overflow-hidden">
        <div aria-hidden className="lattice absolute inset-0" />
        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.15fr_1fr] md:py-24">
          <div className="flex flex-col items-start gap-6">
            <p className="eyebrow rise">{t('eyebrow')}</p>
            <h1
              className="t-display rise"
              style={{ '--rise-delay': '80ms' } as React.CSSProperties}
            >
              {t('title')}
            </h1>
            <p
              className="t-lead text-muted rise max-w-xl"
              style={{ '--rise-delay': '160ms' } as React.CSSProperties}
            >
              {t('lead')}
            </p>
            <div
              className="rise flex flex-wrap gap-3"
              style={{ '--rise-delay': '240ms' } as React.CSSProperties}
            >
              <a href="#review" className={buttonClasses('primary')}>
                {t('ctaReview')}
              </a>
              {galleryEnabled ? (
                <LinkButton href="/design" variant="secondary">
                  {t('ctaGallery')}
                </LinkButton>
              ) : null}
            </div>
          </div>
          <div
            className="rise mx-auto w-full max-w-xs md:max-w-md"
            style={{ '--rise-delay': '200ms' } as React.CSSProperties}
          >
            <Rosette className="w-full" />
          </div>
        </div>
      </section>

      <section id="stores" className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 md:py-24">
        <Reveal>
          <p className="eyebrow">{t('storesEyebrow')}</p>
          <h2 className="t-title mt-2 max-w-2xl">{t('storesTitle')}</h2>
        </Reveal>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {stores.map(({ icon: Icon, title, body }, index) => (
            <Reveal key={title} index={index} className="h-full">
              <Case sheen className="flex h-full flex-col gap-3 p-8">
                <Icon aria-hidden className="text-gold-text size-7" />
                <h3 className="t-heading">{t(title)}</h3>
                <p className="text-muted">{t(body)}</p>
              </Case>
            </Reveal>
          ))}
        </div>
      </section>

      <section id="review" className="bg-sunken">
        <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 md:py-24">
          <Reveal>
            <p className="eyebrow">{t('reviewEyebrow')}</p>
            <h2 className="t-title mt-2 max-w-2xl">{t('reviewTitle')}</h2>
          </Reveal>
          <ol className="mt-10 grid gap-8 md:grid-cols-3">
            {steps.map(({ title, body }, index) => (
              <li key={title}>
                <Reveal index={index} from="start">
                  <Figure className="text-gold-text font-display text-4xl">{index + 1}</Figure>
                  <Ornament className="my-3" />
                  <h3 className="t-heading">{t(title)}</h3>
                  <p className="text-muted mt-2">{t(body)}</p>
                </Reveal>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-band text-on-band">
        <Reveal className="mx-auto flex w-full max-w-4xl flex-col items-center gap-4 px-4 py-20 text-center sm:px-6">
          <p className="t-title">{t('promise')}</p>
          <p className="text-on-band-muted">{t('promiseNote')}</p>
        </Reveal>
      </section>
    </main>
  );
}
