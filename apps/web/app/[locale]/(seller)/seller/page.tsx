import type { StoreSummary } from '@zewarhub/contracts';
import {
  ArrowRight,
  Heart,
  ClipboardCheck,
  FileText,
  ShieldAlert,
  ShieldCheck,
  Store,
  Users,
} from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { JewelArt } from '@/components/brand/brand';
import { LinkButton } from '@/components/ui/button';
import { Case, GemChip } from '@/components/ui/content';
import { Alert, StatusBadge } from '@/components/ui/feedback';
import { serverApi } from '@/lib/server-api';
import { getCurrentUser } from '@/lib/session';
import { STATUS_KEYS } from '@/lib/store-status';
import { StartStoreForm } from './start-store-form';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('seller');
  return { title: t('navOverview') };
}

const GEM = {
  FINE_JEWELLERY: 'gold',
  ARTIFICIAL_JEWELLERY: 'ruby',
  HANDMADE_ART: 'emerald',
} as const;

const ART = {
  FINE_JEWELLERY: 'choker',
  ARTIFICIAL_JEWELLERY: 'jhumka',
  HANDMADE_ART: 'necklace',
} as const;

export default async function SellerHomePage() {
  const [t, user, stores] = await Promise.all([
    getTranslations('seller'),
    getCurrentUser(),
    serverApi<StoreSummary[]>('/v1/stores'),
  ]);
  if (!user) return null;

  return (
    <>
      <div>
        <h1 className="t-title">{t('welcome', { name: user.name })}</h1>
        <p className="text-muted">{t('welcomeLead')}</p>
      </div>

      {user.twoFactorEnabled ? null : (
        <Alert tone="warning" title={t('twoFactorNudgeTitle')}>
          {t('twoFactorNudgeBody')}
        </Alert>
      )}

      {stores.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="t-heading">{t('yourStores')}</h2>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {stores.map((store) => (
              <li key={store.id}>
                <Case sheen gem={GEM[store.storeType]} className="flex h-full flex-col p-0">
                  <div className="velvet flex justify-center p-4">
                    <JewelArt kind={ART[store.storeType]} className="max-w-24" />
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-5">
                    <h3 className="t-heading">{store.name}</h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={STATUS_KEYS[store.status]}>
                        {t(`status.${STATUS_KEYS[store.status]}`)}
                      </StatusBadge>
                      <span className="t-small text-muted">{t(`roles.${store.role}`)}</span>
                    </div>
                    <div className="mt-auto flex flex-wrap gap-2">
                      {store.role === 'OWNER' ? (
                        <LinkButton href={`/seller/stores/${store.id}/application`} size="sm">
                          <ClipboardCheck aria-hidden className="size-4" />
                          {t(`applicationAction.${STATUS_KEYS[store.status]}`)}
                        </LinkButton>
                      ) : null}
                      <LinkButton
                        href={`/seller/stores/${store.id}/team`}
                        variant="secondary"
                        size="sm"
                      >
                        <Users aria-hidden className="size-4" />
                        {t('team')}
                      </LinkButton>
                      {store.role === 'OWNER' ? (
                        <LinkButton
                          href={`/seller/stores/${store.id}/documents`}
                          variant="ghost"
                          size="sm"
                        >
                          <FileText aria-hidden className="size-4" />
                          {t('documents')}
                          <ArrowRight aria-hidden className="mirror-rtl size-4" />
                        </LinkButton>
                      ) : null}
                    </div>
                  </div>
                </Case>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Case gem="rose" className="flex flex-col items-start gap-3">
          <GemChip icon={Store} />
          <h2 className="t-heading">{stores.length > 0 ? t('startAnother') : t('startTitle')}</h2>
          <p className="text-muted">{t('startBody')}</p>
          <StartStoreForm />
        </Case>
        <Case
          sheen
          gem={user.twoFactorEnabled ? 'emerald' : 'jade'}
          className="flex flex-col items-start gap-3"
        >
          <GemChip icon={user.twoFactorEnabled ? ShieldCheck : ShieldAlert} />
          <h2 className="t-heading">{t('securityTitle')}</h2>
          <p className="text-muted">{user.twoFactorEnabled ? t('securityOn') : t('securityOff')}</p>
          <LinkButton href="/seller/security" variant="secondary" size="sm">
            {t('manageSecurity')}
          </LinkButton>
        </Case>
      </div>

      {stores.length === 0 ? (
        <Case gem="gold" className="flex flex-col items-start gap-3">
          <GemChip icon={Heart} />
          <h2 className="t-heading">{t('shoppingTitle')}</h2>
          <p className="text-muted">{t('shoppingBody')}</p>
          <LinkButton href="/account" variant="secondary" size="sm">
            {t('shoppingAction')}
          </LinkButton>
        </Case>
      ) : null}
    </>
  );
}
