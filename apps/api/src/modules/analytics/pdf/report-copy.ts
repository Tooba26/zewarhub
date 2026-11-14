/** Words used in exported files. The Urdu goes to the native review like the rest of the UI. */
export interface ReportCopy {
  title: string;
  period: string;
  generated: string;
  timezone: string;
  demoTitle: string;
  demoBody: string;
  noData: string;
  kpis: {
    revenue: string;
    orders: string;
    averageOrder: string;
    itemsSold: string;
    newCustomers: string;
    returningCustomers: string;
    gross: string;
    refunds: string;
  };
  versusPrevious: string;
  noChange: string;
  newFigure: string;
  revenueChart: string;
  bestByUnits: string;
  bestBySales: string;
  mostDemanded: string;
  columns: {
    rank: string;
    product: string;
    units: string;
    sales: string;
    views: string;
    wishlists: string;
    enquiries: string;
    score: string;
  };
  weights: (views: number, wishlists: number, enquiries: number) => string;
  definitions: string[];
  page: (n: number, of: number) => string;
  removedProduct: string;
  /** Column headings for the CSV files, in order. */
  ordersCsv: string[];
  dailyCsv: string[];
  sourceNames: { SEED: string; CHECKOUT: string };
}

const en: ReportCopy = {
  title: 'Sales report',
  period: 'Period',
  generated: 'Generated',
  timezone: 'Days are counted in',
  demoTitle: 'Demo data',
  demoBody: 'These figures were generated to show how reports work. They are not real sales.',
  noData: 'No sales or visits in this period.',
  kpis: {
    revenue: 'Revenue',
    orders: 'Orders',
    averageOrder: 'Average order',
    itemsSold: 'Items sold',
    newCustomers: 'New customers',
    returningCustomers: 'Returning customers',
    gross: 'Sales before refunds',
    refunds: 'Refunds',
  },
  versusPrevious: 'vs previous period',
  noChange: 'No change',
  newFigure: 'New',
  revenueChart: 'Revenue over the period',
  bestByUnits: 'Best sellers by quantity',
  bestBySales: 'Best sellers by sales',
  mostDemanded: 'Most demanded',
  columns: {
    rank: '#',
    product: 'Product',
    units: 'Quantity',
    sales: 'Sales',
    views: 'Views',
    wishlists: 'Wishlists',
    enquiries: 'Enquiries',
    score: 'Score',
  },
  weights: (v, w, e) =>
    `Score = views × ${String(v)} + wishlists × ${String(w)} + enquiries × ${String(e)}`,
  definitions: [
    'Revenue: paid item totals minus refunds, before ZewarHub commission.',
    'Orders: orders paid in the period, including any later refunded.',
    'New customer: first paid order at this store falls in the period.',
    'Sales by product are before refunds, because a refund covers a whole order.',
  ],
  page: (n, of) => `Page ${String(n)} of ${String(of)}`,
  removedProduct: 'Removed product',
  ordersCsv: [
    'order_id',
    'placed_at',
    'paid_at',
    'status',
    'customer_ref',
    'sku',
    'product',
    'quantity',
    'unit_price',
    'line_total',
    'order_subtotal',
    'order_refunds',
    'currency',
    'data_source',
  ],
  dailyCsv: [
    'day',
    'revenue',
    'sales_before_refunds',
    'refunds',
    'orders',
    'items_sold',
    'new_customers',
    'views',
    'wishlists',
    'enquiries',
    'currency',
    'data_source',
  ],
  sourceNames: { SEED: 'demo', CHECKOUT: 'checkout' },
};

const ur: ReportCopy = {
  title: 'سیلز رپورٹ',
  period: 'مدت',
  generated: 'تیار کی گئی',
  timezone: 'دن اس وقت کے مطابق گنے گئے',
  demoTitle: 'نمونہ ڈیٹا',
  demoBody:
    'یہ اعداد و شمار صرف یہ دکھانے کے لیے بنائے گئے ہیں کہ رپورٹس کیسے کام کرتی ہیں۔ یہ اصل فروخت نہیں ہیں۔',
  noData: 'اس مدت میں کوئی فروخت یا وزٹ نہیں ہوا۔',
  kpis: {
    revenue: 'آمدنی',
    orders: 'آرڈرز',
    averageOrder: 'اوسط آرڈر',
    itemsSold: 'فروخت شدہ اشیاء',
    newCustomers: 'نئے گاہک',
    returningCustomers: 'واپس آنے والے گاہک',
    gross: 'ریفنڈ سے پہلے فروخت',
    refunds: 'ریفنڈز',
  },
  versusPrevious: 'پچھلی مدت کے مقابلے میں',
  noChange: 'کوئی تبدیلی نہیں',
  newFigure: 'نیا',
  revenueChart: 'مدت کے دوران آمدنی',
  bestByUnits: 'تعداد کے لحاظ سے سب سے زیادہ فروخت',
  bestBySales: 'رقم کے لحاظ سے سب سے زیادہ فروخت',
  mostDemanded: 'سب سے زیادہ مانگ',
  columns: {
    rank: '#',
    product: 'پروڈکٹ',
    units: 'تعداد',
    sales: 'فروخت',
    views: 'وزٹ',
    wishlists: 'پسندیدہ',
    enquiries: 'پوچھ گچھ',
    score: 'اسکور',
  },
  weights: (v, w, e) =>
    `اسکور = وزٹ × ${String(v)} + پسندیدہ × ${String(w)} + پوچھ گچھ × ${String(e)}`,
  definitions: [
    'آمدنی: ادا شدہ اشیاء کی کل رقم میں سے ریفنڈ نکال کر، ZewarHub کمیشن سے پہلے۔',
    'آرڈرز: اس مدت میں ادا ہونے والے آرڈرز، بعد میں ریفنڈ ہونے والے بھی شامل۔',
    'نیا گاہک: اس اسٹور پر پہلا ادا شدہ آرڈر اسی مدت میں ہو۔',
    'پروڈکٹ کے لحاظ سے فروخت ریفنڈ سے پہلے کی ہے، کیونکہ ریفنڈ پورے آرڈر پر ہوتا ہے۔',
  ],
  page: (n, of) => `صفحہ ${String(n)} از ${String(of)}`,
  removedProduct: 'ہٹائی گئی پروڈکٹ',
  // Column names stay in English so spreadsheets and scripts read them the same in both languages.
  ordersCsv: en.ordersCsv,
  dailyCsv: en.dailyCsv,
  sourceNames: en.sourceNames,
};

export const reportCopy = (locale: 'en' | 'ur'): ReportCopy => (locale === 'ur' ? ur : en);
