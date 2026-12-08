import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createTryOnSchema,
  type CreateTryOn,
  type TryOnAsset,
  type TryOnTicket,
} from '@zewarhub/contracts';
import { z } from 'zod';
import {
  CurrentPrincipal,
  CurrentStore,
  RequirePermission,
  type Principal,
  type StoreAccess,
} from '../../platform/auth/access.decorators.js';
import { TryOnService } from './try-on.service.js';

const uuidParam = z.uuid();

@ApiTags('Try-on')
@Controller({ path: 'stores/:storeId/products/:productId/try-on', version: '1' })
export class TryOnController {
  constructor(private readonly tryOn: TryOnService) {}

  @RequirePermission('store.read')
  @Get()
  @ApiOperation({ summary: "The piece's try-on image and its real size, if it has one" })
  async get(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<{ tryOn: TryOnAsset | null }> {
    return { tryOn: await this.tryOn.get(principal, access, productId) };
  }

  @RequirePermission('catalog.write')
  // Not the bare path: `POST products/:productId/:action` already answers there.
  @Post('uploads')
  @ApiOperation({ summary: 'Start uploading a cut-out; it replaces the current try-on image' })
  create(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Body({ schema: createTryOnSchema }) body: CreateTryOn,
  ): Promise<TryOnTicket> {
    return this.tryOn.create(principal, access, productId, body);
  }

  @RequirePermission('catalog.write')
  @Post('complete')
  @HttpCode(202)
  @ApiOperation({ summary: 'Confirm the upload; the cut-out is checked in the background' })
  complete(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<TryOnAsset> {
    return this.tryOn.complete(principal, access, productId);
  }

  @RequirePermission('catalog.write')
  @Delete()
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove the try-on image' })
  remove(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<void> {
    return this.tryOn.remove(principal, access, productId);
  }
}
