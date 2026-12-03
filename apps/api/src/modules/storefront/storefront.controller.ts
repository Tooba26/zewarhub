import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  enquirySchema,
  enquiryStatusSchema,
  type Enquiry,
  type EnquiryInput,
  type EnquiryStatus,
  type MarketplaceFeed,
  STORE_TYPES,
  type PublicProduct,
  type PublicProductList,
  type PublicStoreDetail,
} from '@zewarhub/contracts';
import { z } from 'zod';
import {
  CurrentPrincipal,
  CurrentStore,
  Public,
  RequirePermission,
  type AuthenticatedRequest,
  type Principal,
  type StoreAccess,
} from '../../platform/auth/access.decorators.js';
import { StorefrontService } from './storefront.service.js';

const uuidParam = z.uuid();

@ApiTags('Public')
@Controller({ path: 'public/stores/:storeId', version: '1' })
export class StorefrontController {
  constructor(private readonly storefront: StorefrontService) {}

  @Public()
  @Get('detail')
  @ApiOperation({ summary: 'A store’s public page: trust score, policies and product count' })
  async store(
    @Param('storeId', { schema: uuidParam }) storeId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<PublicStoreDetail> {
    await this.storefront.throttle(request.ip);
    return this.storefront.store(storeId);
  }

  @Public()
  @Get('products')
  @ApiOperation({ summary: 'Published products, newest first, 24 at a time' })
  async products(
    @Param('storeId', { schema: uuidParam }) storeId: string,
    @Req() request: AuthenticatedRequest,
    @Query('cursor', { schema: uuidParam.optional() }) cursor?: string,
  ): Promise<PublicProductList> {
    await this.storefront.throttle(request.ip);
    return this.storefront.products(storeId, cursor);
  }

  @Public()
  @Get('products/:productId')
  @ApiOperation({
    summary: 'A published product. Counts one view per visitor per day, without storing who.',
  })
  async product(
    @Param('storeId', { schema: uuidParam }) storeId: string,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<PublicProduct> {
    await this.storefront.throttle(request.ip);
    return this.storefront.product(storeId, productId, {
      ip: request.ip,
      agent: request.get('user-agent'),
    });
  }

  @Public()
  @Post('products/:productId/enquiries')
  @HttpCode(202)
  @ApiOperation({ summary: 'Ask the store about a product. Rate-limited, with a CAPTCHA.' })
  async enquire(
    @Param('storeId', { schema: uuidParam }) storeId: string,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Body({ schema: enquirySchema }) input: EnquiryInput,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ received: true }> {
    await this.storefront.enquire(storeId, productId, input, request.ip);
    return { received: true };
  }
}

@ApiTags('Public')
@Controller({ path: 'public/feed', version: '1' })
export class MarketplaceController {
  constructor(private readonly storefront: StorefrontService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'The newest pieces from every approved store, 24 at a time' })
  async feed(
    @Req() request: AuthenticatedRequest,
    @Query('cursor', { schema: uuidParam.optional() }) cursor?: string,
    @Query('type', { schema: z.enum(STORE_TYPES).optional() })
    type?: (typeof STORE_TYPES)[number],
  ): Promise<MarketplaceFeed> {
    await this.storefront.throttle(request.ip);
    return this.storefront.feed(cursor, type);
  }
}

@ApiTags('Stores')
@Controller({ path: 'stores/:storeId/enquiries', version: '1' })
export class EnquiriesController {
  constructor(private readonly storefront: StorefrontService) {}

  @RequirePermission('store.read')
  @Get()
  @ApiOperation({ summary: 'Customers’ enquiries, newest first' })
  list(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<Enquiry[]> {
    return this.storefront.enquiries(principal, access);
  }

  @RequirePermission('store.update')
  @Put(':enquiryId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Mark an enquiry handled, or new again' })
  mark(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('enquiryId', { schema: uuidParam }) enquiryId: string,
    @Body({ schema: enquiryStatusSchema }) input: { status: EnquiryStatus },
  ): Promise<void> {
    return this.storefront.markEnquiry(principal, access, enquiryId, input.status);
  }
}
