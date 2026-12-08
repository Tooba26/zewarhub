import { Module } from '@nestjs/common';
import { MediaView } from '../media/media-view.js';
import { ReportsModule } from '../reports/reports.module.js';
import { DemandCounter } from './demand-counter.js';
import {
  EnquiriesController,
  MarketplaceController,
  StorefrontController,
} from './storefront.controller.js';
import { ProductCards } from './product-cards.js';
import { TryOnView } from '../try-on/try-on.service.js';
import { StorefrontService } from './storefront.service.js';

/** Public store and product pages, enquiries, and the store's list of them. */
@Module({
  imports: [ReportsModule],
  controllers: [StorefrontController, MarketplaceController, EnquiriesController],
  providers: [StorefrontService, DemandCounter, MediaView, ProductCards, TryOnView],
})
export class StorefrontModule {}
