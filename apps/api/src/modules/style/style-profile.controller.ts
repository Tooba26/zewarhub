import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  updateStyleProfileSchema,
  type StyleProfile,
  type UpdateStyleProfile,
} from '@zewarhub/contracts';
import { z } from 'zod';
import {
  CurrentPrincipal,
  CurrentStore,
  RequirePermission,
  type Principal,
  type StoreAccess,
} from '../../platform/auth/access.decorators.js';
import { StyleProfileService } from './style-profile.service.js';

const uuidParam = z.uuid();

@ApiTags('Catalog')
@Controller({ path: 'stores/:storeId/products/:productId/style-profile', version: '1' })
export class StyleProfileController {
  constructor(private readonly profiles: StyleProfileService) {}

  @RequirePermission('store.read')
  @Get()
  @ApiOperation({ summary: 'How the piece looks: drafted fields, measured colours and sources' })
  get(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<StyleProfile> {
    return this.profiles.get(principal, access, productId);
  }

  @RequirePermission('catalog.write')
  @Put()
  @ApiOperation({
    summary: 'Correct fields (they become the seller’s and drafts keep them) or release them',
  })
  update(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Body({ schema: updateStyleProfileSchema }) input: UpdateStyleProfile,
  ): Promise<StyleProfile> {
    return this.profiles.update(principal, access, productId, input);
  }

  @RequirePermission('catalog.write')
  @Post('redraft')
  @HttpCode(202)
  @ApiOperation({ summary: 'Draft the profile again now. The seller’s fields are kept.' })
  redraft(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<StyleProfile> {
    return this.profiles.redraft(principal, access, productId);
  }
}
