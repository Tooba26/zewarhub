import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { DataTable, Figure, Td, Th } from '@/components/ui/content';
import { Badge } from '@/components/ui/feedback';
import { formatDate, formatMoney } from '@/lib/format';
import { orders, orderTone } from '@/lib/sample-data';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard');
  return { title: t('navOrders') };
}

export default async function OrdersPage() {
  const [t, locale] = await Promise.all([getTranslations('dashboard'), getLocale()]);
  return (
    <>
      <div>
        <h1 className="t-title">{t('navOrders')}</h1>
        <p className="text-muted">{t('ordersLead')}</p>
      </div>
      <DataTable caption={t('ordersCaption')} scrollLabel={t('ordersScrollLabel')}>
        <thead>
          <tr>
            <Th>{t('colOrder')}</Th>
            <Th>{t('colDate')}</Th>
            <Th>{t('colItem')}</Th>
            <Th numeric>{t('colTotal')}</Th>
            <Th>{t('colStatus')}</Th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.id} className="data-row">
              <Td>
                <Figure>{order.id}</Figure>
              </Td>
              <Td>
                {/* A date mixes Urdu month names with digits, so it follows the page direction. */}
                <time dateTime={order.date}>
                  {formatDate(new Date(`${order.date}T12:00:00+05:00`), locale)}
                </time>
              </Td>
              <Td>{t(order.item)}</Td>
              <Td numeric>
                <Figure>{formatMoney(order.total, locale)}</Figure>
              </Td>
              <Td>
                <Badge tone={orderTone[order.status]}>{t(order.status)}</Badge>
              </Td>
            </tr>
          ))}
        </tbody>
      </DataTable>
    </>
  );
}
