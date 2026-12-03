import { Module } from '@nestjs/common';
import { MediaView } from '../media/media-view.js';
import { AccountController } from './account.controller.js';
import { AccountService } from './account.service.js';

/** Customer accounts (M13): profile, addresses, wishlist, saved looks, export and deletion. */
@Module({
  controllers: [AccountController],
  providers: [AccountService, MediaView],
  exports: [AccountService],
})
export class CustomersModule {}
