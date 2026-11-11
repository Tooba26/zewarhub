import { Injectable } from '@nestjs/common';
import type { Category, Collection, CollectionInput } from '@zewarhub/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { newId } from './products.service.js';

const nameTaken = () =>
  new AppException(
    'CONFLICT',
    409,
    'Name in use',
    'This store already has a collection with that name.',
    [{ path: 'name', message: 'Name in use' }],
  );

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

@Injectable()
export class CollectionsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly prisma: PrismaService,
  ) {}

  /** Categories are global and the same for everyone, so they are read without a store. */
  async categories(): Promise<Category[]> {
    const rows = await this.prisma.category.findMany({ orderBy: { position: 'asc' } });
    return rows.map((c) => ({
      id: c.id,
      slug: c.slug,
      nameEn: c.nameEn,
      nameUr: c.nameUr,
      productTypes: c.productTypes,
    }));
  }

  async list(principal: Principal, access: StoreAccess): Promise<Collection[]> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const rows = await tx.collection.findMany({
        where: { storeId },
        orderBy: { name: 'asc' },
        include: { _count: { select: { products: true } } },
      });
      return rows.map((c) => ({ id: c.id, name: c.name, productCount: c._count.products }));
    });
  }

  async create(
    principal: Principal,
    access: StoreAccess,
    input: CollectionInput,
  ): Promise<Collection> {
    const { storeId } = access;
    try {
      return await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
        const id = await newId(tx);
        await tx.collection.create({ data: { id, storeId, name: input.name } });
        return { id, name: input.name, productCount: 0 };
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw nameTaken();
      throw error;
    }
  }

  async rename(
    principal: Principal,
    access: StoreAccess,
    collectionId: string,
    input: CollectionInput,
  ): Promise<Collection> {
    const { storeId } = access;
    try {
      return await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
        const saved = await tx.collection.updateMany({
          where: { id: collectionId, storeId },
          data: { name: input.name },
        });
        if (saved.count !== 1) throw new AppException('NOT_FOUND', 404, 'Not found');
        const productCount = await tx.collectionProduct.count({ where: { collectionId, storeId } });
        return { id: collectionId, name: input.name, productCount };
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw nameTaken();
      throw error;
    }
  }

  /** Removing a collection leaves its products as they are. */
  async remove(principal: Principal, access: StoreAccess, collectionId: string): Promise<void> {
    const { storeId } = access;
    await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const removed = await tx.collection.deleteMany({ where: { id: collectionId, storeId } });
      if (removed.count !== 1) throw new AppException('NOT_FOUND', 404, 'Not found');
    });
  }
}
