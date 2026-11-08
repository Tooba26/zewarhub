/**
 * Invented for design review only, and shown only behind the design gallery switch. Totals are
 * calculated from these rows, so every page of the preview agrees. Real figures come from database
 * queries in M8.
 */
export type ArtKind = 'ring' | 'bangle' | 'jhumka' | 'choker' | 'necklace';
export type ProductKey = 'itemRing' | 'itemBangles' | 'itemEarrings' | 'itemChoker' | 'itemPendant';
export type OrderStatus =
  'orderPaid' | 'orderShipped' | 'orderDelivered' | 'orderPending' | 'orderCancelled';

export const TOLA_GRAMS = 11.664;
export const LOW_STOCK_BELOW = 5;

export const products: {
  sku: string;
  name: ProductKey;
  art: ArtKind;
  grams: number;
  price: number;
  stock: number;
}[] = [
  { sku: 'NJ-RNG-0142', name: 'itemRing', art: 'ring', grams: 11.66, price: 412000, stock: 3 },
  { sku: 'NJ-BNG-0087', name: 'itemBangles', art: 'bangle', grams: 34.99, price: 57000, stock: 12 },
  { sku: 'NJ-EAR-0231', name: 'itemEarrings', art: 'jhumka', grams: 8.2, price: 289000, stock: 1 },
  { sku: 'NJ-CHK-0310', name: 'itemChoker', art: 'choker', grams: 23.33, price: 824000, stock: 6 },
  { sku: 'NJ-PND-0056', name: 'itemPendant', art: 'necklace', grams: 3.9, price: 148000, stock: 9 },
];

const rawOrders: { id: string; date: string; sku: string; status: OrderStatus }[] = [
  { id: 'ZH-10482', date: '2026-11-05', sku: 'NJ-CHK-0310', status: 'orderPaid' },
  { id: 'ZH-10479', date: '2026-11-04', sku: 'NJ-RNG-0142', status: 'orderShipped' },
  { id: 'ZH-10471', date: '2026-11-02', sku: 'NJ-BNG-0087', status: 'orderDelivered' },
  { id: 'ZH-10466', date: '2026-10-31', sku: 'NJ-PND-0056', status: 'orderPending' },
  { id: 'ZH-10460', date: '2026-10-29', sku: 'NJ-EAR-0231', status: 'orderCancelled' },
  { id: 'ZH-10455', date: '2026-10-27', sku: 'NJ-RNG-0142', status: 'orderDelivered' },
  { id: 'ZH-10449', date: '2026-10-24', sku: 'NJ-EAR-0231', status: 'orderDelivered' },
  { id: 'ZH-10441', date: '2026-10-21', sku: 'NJ-PND-0056', status: 'orderDelivered' },
  { id: 'ZH-10436', date: '2026-10-18', sku: 'NJ-BNG-0087', status: 'orderDelivered' },
  { id: 'ZH-10428', date: '2026-10-15', sku: 'NJ-CHK-0310', status: 'orderDelivered' },
  { id: 'ZH-10421', date: '2026-10-12', sku: 'NJ-EAR-0231', status: 'orderDelivered' },
];

function productFor(sku: string) {
  const product = products.find((candidate) => candidate.sku === sku);
  if (!product) throw new Error(`Unknown sample product ${sku}`);
  return product;
}

export const orders = rawOrders.map((order) => {
  const product = productFor(order.sku);
  return { ...order, item: product.name, total: product.price };
});

export const orderTone = {
  orderPaid: 'info',
  orderShipped: 'info',
  orderDelivered: 'success',
  orderPending: 'warning',
  orderCancelled: 'danger',
} as const;

const counted = orders.filter(
  (order) => order.status !== 'orderPending' && order.status !== 'orderCancelled',
);
const countedTotal = counted.reduce((sum, order) => sum + order.total, 0);

export const summary = {
  sales: countedTotal,
  orders: counted.length,
  average: Math.round(countedTotal / counted.length),
  lowStock: products.filter((product) => product.stock < LOW_STOCK_BELOW),
};

const SAMPLE_TODAY = Date.parse('2026-11-06T12:00:00+05:00');
const DAY_MS = 86_400_000;

/** Sales in four weekly buckets, oldest first, with the date each week starts. */
export const weeklySales = [3, 2, 1, 0].map((weeksAgo) => {
  const startsAt = SAMPLE_TODAY - (weeksAgo + 1) * 7 * DAY_MS + DAY_MS;
  const endsAt = startsAt + 7 * DAY_MS;
  const total = counted
    .filter((order) => {
      const at = Date.parse(`${order.date}T12:00:00+05:00`);
      return at >= startsAt && at < endsAt;
    })
    .reduce((sum, order) => sum + order.total, 0);
  return { start: new Date(startsAt), total };
});

/** Calendar months, oldest first. The earlier months have no sample order rows behind them. */
export const monthlySales = [
  { start: new Date('2026-06-15T12:00:00+05:00'), total: 1620000 },
  { start: new Date('2026-07-15T12:00:00+05:00'), total: 1380000 },
  { start: new Date('2026-08-15T12:00:00+05:00'), total: 1910000 },
  { start: new Date('2026-09-15T12:00:00+05:00'), total: 2050000 },
  { start: new Date('2026-10-15T12:00:00+05:00'), total: countedTotal },
];

export const topProducts = products
  .map((product) => ({
    name: product.name,
    total: counted
      .filter((order) => order.sku === product.sku)
      .reduce((sum, order) => sum + order.total, 0),
  }))
  .sort((a, b) => b.total - a.total);
