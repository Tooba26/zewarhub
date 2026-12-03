import { Injectable } from '@nestjs/common';
import type { PublicImage, PublicProductCard } from '@zewarhub/contracts';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { MediaView } from '../media/media-view.js';

export interface ProductRef {
  storeId: string;
  productId: string;
}

export interface FoundCard {
  card: PublicProductCard;
  storeName: string;
}

/**
 * Product cards for pieces from any number of stores, read store by store in that store's public
 * scope: approved stores and published products only, exactly as a visitor sees them. Pieces not
 * on sale come back missing. The transaction's store is cleared again before returning.
 */
@Injectable()
export class ProductCards {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly media: MediaView,
  ) {}

  async read(tx: TenantTx, refs: ProductRef[]): Promise<Map<string, FoundCard>> {
    const byStore = new Map<string, string[]>();
    for (const ref of refs) {
      byStore.set(ref.storeId, [...(byStore.get(ref.storeId) ?? []), ref.productId]);
    }
    const found = new Map<string, FoundCard>();
    for (const [storeId, productIds] of byStore) {
      await this.tenantDb.enterStore(tx, storeId);
      const store = await tx.store.findUnique({
        where: { id: storeId },
        select: { status: true, name: true },
      });
      if (store?.status !== 'APPROVED') continue;
      const products = await tx.product.findMany({
        where: { storeId, id: { in: productIds }, status: 'PUBLISHED' },
        select: {
          id: true,
          titleEn: true,
          titleUr: true,
          productType: true,
          variants: { select: { priceMinor: true, currency: true } },
          media: {
            where: { removedAt: null, status: 'READY', kind: 'IMAGE' },
            orderBy: { position: 'asc' },
            take: 1,
            include: { renditions: true },
          },
        },
      });
      for (const p of products) {
        const cover = p.media[0];
        let image: PublicImage | null = null;
        if (cover) {
          const urls = await this.media.urls(cover);
          const url = urls.medium ?? urls.large ?? urls.thumb;
          image = url
            ? {
                url,
                width: cover.width,
                height: cover.height,
                altEn: cover.altEn,
                altUr: cover.altUr,
              }
            : null;
        }
        const prices = p.variants.map((v) => Number(v.priceMinor)).filter((n) => n > 0);
        found.set(p.id, {
          storeName: store.name,
          card: {
            id: p.id,
            titleEn: p.titleEn,
            titleUr: p.titleUr,
            productType: p.productType,
            fromPriceMinor: prices.length ? Math.min(...prices) : 0,
            currency: p.variants[0]?.currency ?? 'PKR',
            image,
          },
        });
      }
    }
    await this.tenantDb.enterStore(tx, '');
    return found;
  }
}
