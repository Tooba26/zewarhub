import { METALS, type MetalRate, type PlatformSettings } from '@zewarhub/contracts';
import { Clock, TriangleAlert } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Case, DataTable, Figure, Td, Th } from '@/components/ui/content';
import { Badge } from '@/components/ui/feedback';
import { rupees } from '@/lib/analytics';
import { formatDate, formatMoney } from '@/lib/format';
import { serverApi } from '@/lib/server-api';
import { getCurrentUser } from '@/lib/session';
import { RateForm, SettingsForm } from './rates-forms';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('rates');
  return { title: t('title') };
}

/** Rates for pure metal. The newest of each metal is the one formula prices use. */
export default async function RatesPage() {
  const [t, locale, user, rates, settings] = await Promise.all([
    getTranslations('rates'),
    getLocale(),
    getCurrentUser(),
    serverApi<MetalRate[]>('/v1/admin/pricing/rates'),
    serverApi<PlatformSettings>('/v1/admin/pricing/settings'),
  ]);
  const canEdit = user?.platformRole === 'ADMIN';
  const current = METALS.map((metal) => rates.find((r) => r.metal === metal) ?? null);
  const when = (iso: string) => formatDate(new Date(iso), locale);

  return (
    <>
      <div>
        <h1 className="t-title">{t('title')}</h1>
        <p className="text-muted max-w-2xl">{t('lead')}</p>
      </div>

      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {METALS.map((metal, i) => {
          const rate = current[i];
          return (
            <li key={metal}>
              <Case gem={rate?.stale ? 'ruby' : 'gold'} className="flex h-full flex-col gap-1">
                <p className="t-small text-muted">{t(`metals.${metal}`)}</p>
                {rate ? (
                  <>
                    <p className="text-xl font-semibold">
                      <Figure>{formatMoney(rupees(rate.perTolaMinor), locale)}</Figure>{' '}
                      <span className="t-small text-muted font-normal">{t('perTolaShort')}</span>
                    </p>
                    <p className="t-small text-muted">
                      <Figure>{formatMoney(rupees(rate.perGramMinor), locale)}</Figure>{' '}
                      {t('perGramShort')}
                    </p>
                    <div className="mt-auto pt-2">
                      {rate.stale ? (
                        <Badge tone="danger" icon={TriangleAlert}>
                          {t('stale', { date: when(rate.effectiveAt) })}
                        </Badge>
                      ) : (
                        <Badge tone="success" icon={Clock}>
                          {t('fresh', { date: when(rate.effectiveAt) })}
                        </Badge>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-muted">{t('none')}</p>
                )}
              </Case>
            </li>
          );
        })}
      </ul>

      <RateForm canEdit={canEdit} />
      <SettingsForm initial={settings} canEdit={canEdit} />

      <section>
        <h2 className="t-heading mb-3">{t('historyTitle')}</h2>
        {rates.length === 0 ? (
          <p className="text-muted">{t('none')}</p>
        ) : (
          <DataTable caption={t('historyTitle')} scrollLabel={t('historyTitle')}>
            <thead>
              <tr>
                <Th>{t('colWhen')}</Th>
                <Th>{t('metal')}</Th>
                <Th numeric>{t('perTola')}</Th>
                <Th numeric>{t('perGram')}</Th>
                <Th>{t('colEntered')}</Th>
                <Th>{t('colBy')}</Th>
              </tr>
            </thead>
            <tbody>
              {rates.map((r) => (
                <tr key={r.id} className="data-row">
                  <Td>{when(r.effectiveAt)}</Td>
                  <Td>{t(`metals.${r.metal}`)}</Td>
                  <Td numeric>
                    <Figure>{formatMoney(rupees(r.perTolaMinor), locale)}</Figure>
                  </Td>
                  <Td numeric>
                    <Figure>{formatMoney(rupees(r.perGramMinor), locale)}</Figure>
                  </Td>
                  <Td>{r.enteredUnit === 'TOLA' ? t('perTola') : t('perGram')}</Td>
                  <Td>{r.enteredByName ?? '–'}</Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>
    </>
  );
}
