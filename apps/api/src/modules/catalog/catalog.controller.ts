import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  collectionInputSchema,
  createProductSchema,
  lowThresholdInputSchema,
  productActionInputSchema,
  productActionSchema,
  productStatusSchema,
  stockMovementInputSchema,
  updateProductSchema,
  type Category,
  type Collection,
  type CollectionInput,
  type CreateProduct,
  type LowStockItem,
  type LowThresholdInput,
  type Product,
  type ProductAction,
  type ProductActionInput,
  type ProductPage,
  type ProductStatus,
  type Stock,
  type StockMovement,
  type StockMovementInput,
  type StoreType,
  type UpdateProduct,
} from '@zewarhub/contracts';
import { z } from 'zod';
import {
  Authenticated,
  CurrentPrincipal,
  CurrentStore,
  RequirePermission,
  type Principal,
  type StoreAccess,
} from '../../platform/auth/access.decorators.js';
import { CollectionsService } from './collections.service.js';
import { InventoryService } from './inventory.service.js';
import { ProductsService } from './products.service.js';

const uuidParam = z.uuid();

@ApiTags('Catalog')
@Controller({ path: 'catalog', version: '1' })
export class CategoriesController {
  constructor(private readonly collections: CollectionsService) {}

  @Authenticated()
  @Get('categories')
  @ApiOperation({ summary: 'Product categories, in English and Urdu, with the types they suit' })
  categories(): Promise<Category[]> {
    return this.collections.categories();
  }
}

@ApiTags('Catalog')
@Controller({ path: 'stores/:storeId/products', version: '1' })
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly inventory: InventoryService,
  ) {}

  @RequirePermission('store.read')
  @Get()
  @ApiOperation({ summary: 'Products, newest first, with counts per status' })
  list(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Query('status', { schema: productStatusSchema.optional() }) status?: ProductStatus,
    @Query('q', { schema: z.string().trim().max(100).optional() }) q?: string,
    @Query('cursor', { schema: uuidParam.optional() }) cursor?: string,
  ): Promise<ProductPage> {
    return this.products.list(principal, access, {
      ...(status ? { status } : {}),
      ...(q ? { q } : {}),
      ...(cursor ? { cursor } : {}),
    });
  }

  @RequirePermission('catalog.write')
  @Post()
  @ApiOperation({ summary: 'Start a draft product with one variant' })
  create(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: createProductSchema }) body: CreateProduct,
  ): Promise<Product> {
    return this.products.create(principal, access, body);
  }

  @RequirePermission('store.read')
  @Get(':productId')
  @ApiOperation({ summary: 'A product with its variants, stock, publish checks and warnings' })
  get(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<Product> {
    return this.products.get(principal, access, productId);
  }

  @RequirePermission('catalog.write')
  @Patch(':productId')
  @ApiOperation({
    summary: 'Save part of a product, with the version it was read at. Refused with 409 if stale.',
  })
  update(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Body({ schema: updateProductSchema }) body: UpdateProduct,
  ): Promise<Product> {
    return this.products.update(principal, access, productId, body);
  }

  @RequirePermission('catalog.write')
  @Post(':productId/:action')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Publish, unpublish, archive or restore. Publishing needs an approved store.',
  })
  act(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Param('action', { schema: productActionSchema }) action: ProductAction,
    @Body({ schema: productActionInputSchema }) body: ProductActionInput,
  ): Promise<Product> {
    return this.products.act(principal, access, productId, action, body.version);
  }

  @RequirePermission('catalog.write')
  @Delete(':productId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a draft that has no stock history' })
  remove(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<void> {
    return this.products.remove(principal, access, productId);
  }

  @RequirePermission('store.read')
  @Get(':productId/stock-movements')
  @ApiOperation({ summary: 'The latest stock ledger entries for this product' })
  history(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<StockMovement[]> {
    return this.inventory.history(principal, access, productId);
  }
}

@ApiTags('Catalog')
@Controller({ path: 'stores/:storeId', version: '1' })
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly products: ProductsService,
  ) {}

  @RequirePermission('store.read')
  @Get('product-types')
  @ApiOperation({ summary: 'The product types this store may list, from its application' })
  productTypes(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<StoreType[]> {
    return this.products.types(principal, access);
  }

  @RequirePermission('inventory.write')
  @Post('variants/:variantId/stock-movements')
  @ApiOperation({ summary: 'Record stock in or out. The level moves with the ledger entry.' })
  move(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('variantId', { schema: uuidParam }) variantId: string,
    @Body({ schema: stockMovementInputSchema }) body: StockMovementInput,
  ): Promise<{ stock: Stock; movement: StockMovement }> {
    return this.inventory.move(principal, access, variantId, body);
  }

  @RequirePermission('inventory.write')
  @Put('variants/:variantId/low-threshold')
  @ApiOperation({ summary: 'Set or clear the low-stock level for a variant' })
  threshold(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('variantId', { schema: uuidParam }) variantId: string,
    @Body({ schema: lowThresholdInputSchema }) body: LowThresholdInput,
  ): Promise<Stock> {
    return this.inventory.setThreshold(principal, access, variantId, body);
  }

  @RequirePermission('store.read')
  @Get('inventory/low-stock')
  @ApiOperation({ summary: 'Variants at or below their low-stock level' })
  lowStock(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<LowStockItem[]> {
    return this.inventory.lowStock(principal, access);
  }
}

@ApiTags('Catalog')
@Controller({ path: 'stores/:storeId/collections', version: '1' })
export class CollectionsController {
  constructor(private readonly collections: CollectionsService) {}

  @RequirePermission('store.read')
  @Get()
  @ApiOperation({ summary: 'The store collections, with product counts' })
  list(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<Collection[]> {
    return this.collections.list(principal, access);
  }

  @RequirePermission('catalog.write')
  @Post()
  @ApiOperation({ summary: 'Create a collection. Names are unique per store.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: collectionInputSchema }) body: CollectionInput,
  ): Promise<Collection> {
    return this.collections.create(principal, access, body);
  }

  @RequirePermission('catalog.write')
  @Patch(':collectionId')
  @ApiOperation({ summary: 'Rename a collection' })
  rename(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('collectionId', { schema: uuidParam }) collectionId: string,
    @Body({ schema: collectionInputSchema }) body: CollectionInput,
  ): Promise<Collection> {
    return this.collections.rename(principal, access, collectionId, body);
  }

  @RequirePermission('catalog.write')
  @Delete(':collectionId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a collection. Its products are kept.' })
  remove(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('collectionId', { schema: uuidParam }) collectionId: string,
  ): Promise<void> {
    return this.collections.remove(principal, access, collectionId);
  }
}
