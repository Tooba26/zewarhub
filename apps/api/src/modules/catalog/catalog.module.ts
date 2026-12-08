import { Module } from '@nestjs/common';
import { DisputesService } from '../media/disputes.service.js';
import { DisputesController, MediaController } from '../media/media.controller.js';
import { MediaView } from '../media/media-view.js';
import { MediaService } from '../media/media.service.js';
import {
  CategoriesController,
  CollectionsController,
  InventoryController,
  ProductsController,
} from './catalog.controller.js';
import { CollectionsService } from './collections.service.js';
import { ImportsController } from './imports.controller.js';
import { ImportsService } from './imports.service.js';
import { TryOnController } from '../try-on/try-on.controller.js';
import { TryOnService, TryOnView } from '../try-on/try-on.service.js';
import { InventoryService } from './inventory.service.js';
import { ProductsService } from './products.service.js';

/** Products, their media and stock, CSV import, and the staff side of AI-disclosure disputes. */
@Module({
  controllers: [
    CategoriesController,
    ProductsController,
    MediaController,
    TryOnController,
    InventoryController,
    CollectionsController,
    ImportsController,
    DisputesController,
  ],
  providers: [
    ProductsService,
    InventoryService,
    CollectionsService,
    MediaView,
    MediaService,
    TryOnView,
    TryOnService,
    DisputesService,
    ImportsService,
  ],
})
export class CatalogModule {}
