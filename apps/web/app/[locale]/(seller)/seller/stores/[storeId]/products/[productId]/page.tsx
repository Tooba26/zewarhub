import {
  roleAllows,
  type Category,
  type Collection,
  type Product,
  type StockMovement,
  type StoreSummary,
} from '@zewarhub/contracts';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { serverApi, ServerApiError } from '@/lib/server-api';
import { STEPS, type Step } from '@/lib/product-form';
import { ProductEditor } from './product-editor';

type Props = {
  params: Promise<{ storeId: string; productId: string }>;
  searchParams: Promise<{ step?: string }>;
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('catalog');
  return { title: t('editTitle') };
}

export default async function ProductPage({ params, searchParams }: Props) {
  const { storeId, productId } = await params;
  const { step } = await searchParams;
  let product: Product;
  let categories: Category[];
  let collections: Collection[];
  let history: StockMovement[];
  let store: StoreSummary;
  try {
    [product, categories, collections, history, store] = await Promise.all([
      serverApi<Product>(`/v1/stores/${storeId}/products/${productId}`),
      serverApi<Category[]>('/v1/catalog/categories'),
      serverApi<Collection[]>(`/v1/stores/${storeId}/collections`),
      serverApi<StockMovement[]>(`/v1/stores/${storeId}/products/${productId}/stock-movements`),
      serverApi<StoreSummary>(`/v1/stores/${storeId}`),
    ]);
  } catch (error) {
    // Another store's product, or a malformed ID, looks the same as a missing one.
    if (error instanceof ServerApiError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    throw error;
  }
  const initialStep: Step = STEPS.includes(step as Step) ? (step as Step) : 'basics';

  return (
    <ProductEditor
      key={product.id}
      storeId={storeId}
      initial={product}
      categories={categories}
      collections={collections}
      history={history}
      canEdit={roleAllows(store.role, 'catalog.write')}
      canStock={roleAllows(store.role, 'inventory.write')}
      initialStep={initialStep}
    />
  );
}
