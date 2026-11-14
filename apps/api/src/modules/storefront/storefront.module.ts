import { Module } from '@nestjs/common';
import { MediaView } from '../media/media-view.js';
import { ReportsModule } from '../reports/reports.module.js';
import { DemandCounter } from './demand-counter.js';
import { EnquiriesController, StorefrontController } from './storefront.controller.js';
import { StorefrontService } from './storefront.service.js';

/** Public store and product pages, enquiries, and the store's list of them. */
@Module({
  imports: [ReportsModule],
  controllers: [StorefrontController, EnquiriesController],
  providers: [StorefrontService, DemandCounter, MediaView],
})
export class StorefrontModule {}
