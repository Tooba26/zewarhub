import { ClipboardList, SearchCheck, UserCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { Reveal } from '@/components/motion/motion';
import { Case, Figure, GemChip } from '@/components/ui/content';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('public');
  return { title: t('navReview') };
}

const steps = [
  { icon: ClipboardList, gem: 'sapphire', title: 'stepApplyTitle', body: 'stepApplyBody' },
  { icon: SearchCheck, gem: 'amethyst', title: 'stepCheckTitle', body: 'stepCheckBody' },
  { icon: UserCheck, gem: 'emerald', title: 'stepDecideTitle', body: 'stepDecideBody' },
] as const;

export default function HowItWorksPage() {
  const t = useTranslations('home');
  return (
    <main id="content" className="flex flex-1 flex-col">
      <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 md:py-16">
        <p className="eyebrow">{t('reviewEyebrow')}</p>
        <h1 className="t-title mt-2 max-w-2xl">{t('reviewTitle')}</h1>
        <ol className="mt-10 grid gap-5 md:grid-cols-3">
          {steps.map(({ icon, gem, title, body }, index) => (
            <li key={title}>
              <Reveal index={index} from="start" className="h-full">
                <Case sheen gem={gem} className="flex h-full flex-col gap-3 p-8">
                  <div className="flex items-center justify-between">
                    <GemChip icon={icon} />
                    <Figure className="text-gold-text text-3xl">{index + 1}</Figure>
                  </div>
                  <h2 className="t-heading">{t(title)}</h2>
                  <p className="text-muted">{t(body)}</p>
                </Case>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
      <section className="hero">
        <div className="relative mx-auto flex w-full max-w-4xl flex-col items-center gap-4 px-4 py-16 text-center sm:px-6">
          <p className="t-title">{t('promise')}</p>
          <p className="text-[#d9cedc]">{t('promiseNote')}</p>
        </div>
      </section>
    </main>
  );
}
