import { Module } from '@nestjs/common';
import {
  CategoriesController,
  CollectionsController,
  InventoryController,
  ProductsController,
} from './catalog.controller.js';
import { CollectionsService } from './collections.service.js';
import { InventoryService } from './inventory.service.js';
import { ProductsService } from './products.service.js';

@Module({
  controllers: [
    CategoriesController,
    ProductsController,
    InventoryController,
    CollectionsController,
  ],
  providers: [ProductsService, InventoryService, CollectionsService],
})
export class CatalogModule {}
