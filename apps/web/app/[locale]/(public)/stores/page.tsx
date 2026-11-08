import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { JewelArt } from '@/components/brand/brand';
import { Reveal } from '@/components/motion/motion';
import { Case } from '@/components/ui/content';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('public');
  return { title: t('navStores') };
}

const stores = [
  { art: 'choker', gem: 'gold', title: 'fineTitle', body: 'fineBody' },
  { art: 'jhumka', gem: 'ruby', title: 'artificialTitle', body: 'artificialBody' },
  { art: 'necklace', gem: 'emerald', title: 'artifactsTitle', body: 'artifactsBody' },
] as const;

export default function StoresPage() {
  const t = useTranslations('home');
  return (
    <main id="content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6 md:py-16">
      <p className="eyebrow">{t('storesEyebrow')}</p>
      <h1 className="t-title mt-2 max-w-2xl">{t('storesTitle')}</h1>
      <div className="mt-10 flex flex-col gap-6">
        {stores.map(({ art, gem, title, body }, index) => (
          <Reveal key={title} index={index}>
            <Case sheen gem={gem} className="grid p-0 sm:grid-cols-[14rem_1fr]">
              <div className="velvet flex justify-center p-6">
                <JewelArt kind={art} className="max-w-36" />
              </div>
              <div className="flex flex-col justify-center gap-2 p-6">
                <h2 className="t-heading">{t(title)}</h2>
                <p className="text-muted max-w-2xl">{t(body)}</p>
              </div>
            </Case>
          </Reveal>
        ))}
      </div>
    </main>
  );
}
