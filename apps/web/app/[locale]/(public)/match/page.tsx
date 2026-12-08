import { Camera, ListChecks, Sparkles, type LucideIcon } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { CSSProperties } from 'react';
import { GemChip } from '@/components/ui/content';
import { getCurrentUser } from '@/lib/session';
import { OutfitMatcher } from './outfit-matcher';

const delay = (ms: number) => ({ '--rise-delay': `${String(ms)}ms` }) as CSSProperties;

const steps = [
  { icon: Camera, key: 'step1' },
  { icon: ListChecks, key: 'step2' },
  { icon: Sparkles, key: 'step3' },
] as const satisfies readonly { icon: LucideIcon; key: string }[];

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('match');
  return { title: t('metaTitle') };
}

export default async function MatchPage() {
  const t = await getTranslations('match');
  const user = await getCurrentUser();

  return (
    <main
      id="content"
      className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6"
    >
      <header className="hero overflow-hidden rounded-2xl p-8 md:p-12">
        <div aria-hidden className="lattice-gold absolute inset-0" />
        <div className="relative flex flex-col gap-4">
          <p className="rise font-semibold text-[#e6cb85]">{t('eyebrow')}</p>
          <h1 className="t-title rise" style={delay(80)}>
            {t('title')}
          </h1>
          <p className="rise max-w-2xl text-[#cfe0d8]" style={delay(160)}>
            {t('lead')}
          </p>
          <ol className="mt-2 grid gap-3 sm:grid-cols-3">
            {steps.map(({ icon, key }, index) => (
              <li
                key={key}
                className="rise flex items-center gap-3 rounded-xl border border-[#e6cb85]/30 p-3 text-[#f4e7c3]"
                style={delay(240 + index * 80)}
              >
                <GemChip icon={icon} />
                <span>{t(key)}</span>
              </li>
            ))}
          </ol>
        </div>
      </header>
      <OutfitMatcher signedIn={user !== null} siteKey={process.env['TURNSTILE_SITE_KEY'] ?? null} />
    </main>
  );
}
