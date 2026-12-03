import type { CustomerAddress } from '@zewarhub/contracts';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { serverApi } from '@/lib/server-api';
import { AddressBook } from './address-book';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('addressesTitle'), robots: { index: false } };
}

export default async function AddressesPage() {
  const [t, addresses] = await Promise.all([
    getTranslations('account'),
    serverApi<CustomerAddress[]>('/v1/me/addresses'),
  ]);
  return (
    <>
      <div>
        <h1 className="t-title">{t('addressesTitle')}</h1>
        <p className="text-muted">{t('addressesLead')}</p>
      </div>
      <AddressBook initial={addresses} />
    </>
  );
}
