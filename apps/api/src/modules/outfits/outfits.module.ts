import { Module } from '@nestjs/common';
import { MediaView } from '../media/media-view.js';
import { ReportsModule } from '../reports/reports.module.js';
import { ProductCards } from '../storefront/product-cards.js';
import { TryOnView } from '../try-on/try-on.service.js';
import { OutfitsController } from './outfits.controller.js';
import { OutfitsService } from './outfits.service.js';

/** Outfit matching in the API. Reading the dress and matching run in the worker. */
@Module({
  imports: [ReportsModule],
  controllers: [OutfitsController],
  providers: [OutfitsService, MediaView, ProductCards, TryOnView],
})
export class OutfitsModule {}
