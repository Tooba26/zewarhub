import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { connection } from 'next/server';
import { Hallmark, JewelArt, Rosette } from '@/components/brand/brand';
import { Case, Ornament } from '@/components/ui/content';
import { Badge } from '@/components/ui/feedback';
import { fetchApiStatus } from '@/lib/api-status';
import { Section } from './section';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('gallery') };
}

const swatches = [
  { color: 'var(--canvas)', key: 'swatchCanvas' },
  { color: 'var(--surface)', key: 'swatchSurface' },
  { color: 'var(--ink)', key: 'swatchInk' },
  { color: 'var(--accent)', key: 'swatchAccent' },
  { color: 'linear-gradient(135deg, #ecd490, #cfa64f 55%, #bb9440)', key: 'swatchGold' },
  { color: 'var(--gold-text)', key: 'swatchGoldText' },
] as const;

export default async function FoundationsPage() {
  await connection();
  const [t, brand, status] = await Promise.all([
    getTranslations('gallery'),
    getTranslations('brand'),
    fetchApiStatus(process.env['API_INTERNAL_URL']),
  ]);

  return (
    <>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="t-title">{t('title')}</h1>
          <p className="text-muted mt-2 max-w-2xl">{t('lead')}</p>
        </div>
        <p
          role="status"
          data-testid="api-status"
          data-state={status.state}
          className="t-small flex items-center gap-2"
        >
          <span className="text-muted">{t('apiStatus')}:</span>
          <Badge tone={status.state === 'connected' ? 'success' : 'danger'}>
            {status.state === 'connected' ? t('apiConnected') : t('apiUnavailable')}
          </Badge>
        </p>
      </div>

      <Section title={t('sectionIdentity')}>
        <div className="grid gap-5 sm:grid-cols-3">
          <Case className="flex items-center justify-center gap-3 p-10">
            <Hallmark className="size-12" />
            <span className="t-title">{brand('name')}</span>
          </Case>
          <div className="velvet flex items-center justify-center rounded-xl p-6">
            <Rosette className="size-40" />
          </div>
          <div className="velvet flex items-center justify-center rounded-xl p-6">
            <JewelArt kind="choker" className="max-w-40" />
          </div>
        </div>
      </Section>

      <Section title={t('sectionColour')}>
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {swatches.map(({ color, key }) => (
            <li key={key} className="flex flex-col gap-2">
              <span
                aria-hidden
                className="border-rule block h-20 rounded-xl border"
                style={{ background: color }}
              />
              <span className="t-small">{t(key)}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t('sectionType')}>
        <div className="flex flex-col gap-3">
          <p className="t-display">{t('typeDisplay')}</p>
          <p className="t-title">{t('typeTitle')}</p>
          <Ornament className="max-w-md" />
          <p className="t-lead max-w-2xl">{t('typeLead')}</p>
          <p className="max-w-2xl">{t('typeBody')}</p>
        </div>
      </Section>
    </>
  );
}
