import { Module } from '@nestjs/common';
import { MediaView } from '../media/media-view.js';
import { ProductCards } from '../storefront/product-cards.js';
import { AccountController } from './account.controller.js';
import { CartController } from './cart.controller.js';
import { AccountService } from './account.service.js';
import { CartService } from './cart.service.js';

/** Customer accounts (M13): profile, addresses, wishlist, saved looks, export and deletion. */
@Module({
  controllers: [AccountController, CartController],
  providers: [AccountService, CartService, MediaView, ProductCards],
  exports: [AccountService],
})
export class CustomersModule {}
