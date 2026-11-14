import type { PublicTrust } from '@zewarhub/contracts';
import { CircleCheck, CircleDashed, ShieldCheck } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { Case, Figure, GemChip } from '@/components/ui/content';
import { formatNumber } from '@/lib/format';

/**
 * The public trust score with every criterion behind it, met or not. It says plainly that
 * verification is not a guarantee, and never shows internal risk findings.
 */
export async function TrustCard({ trust }: { trust: PublicTrust }) {
  const [t, profile, locale] = await Promise.all([
    getTranslations('storefront'),
    getTranslations('profile'),
    getLocale(),
  ]);
  return (
    <Case gem="emerald" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <GemChip icon={ShieldCheck} />
        <div className="min-w-0 flex-1">
          <h2 className="t-heading">{t('trustTitle')}</h2>
          <p className="t-small text-muted">{t('trustLead')}</p>
        </div>
        <p
          className="text-4xl font-semibold"
          aria-label={profile('scoreLabel', { score: trust.score })}
        >
          <Figure>{formatNumber(trust.score, locale)}</Figure>
          <span className="t-small text-muted font-normal"> / 100</span>
        </p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {trust.criteria.map((c) => (
          <li key={c.key} className="flex items-start gap-3">
            {c.met ? (
              <CircleCheck aria-hidden className="text-success mt-0.5 size-5 shrink-0" />
            ) : (
              <CircleDashed aria-hidden className="text-muted mt-0.5 size-5 shrink-0" />
            )}
            <span>
              {profile(`criteria.${c.key}`)}
              <span className="sr-only"> · {c.met ? profile('met') : profile('notMet')}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="t-small text-muted">{profile('notGuarantee')}</p>
    </Case>
  );
}
