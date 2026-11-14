import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createMediaUploadSchema,
  disputeStatusSchema,
  reorderMediaSchema,
  resolveDisputeSchema,
  updateMediaSchema,
  type CreateMediaUpload,
  type DisputeStatus,
  type DisputeSummary,
  type MediaItem,
  type MediaUploadTicket,
  type ReorderMedia,
  type ResolveDispute,
  type UpdateMedia,
} from '@zewarhub/contracts';
import { z } from 'zod';
import {
  CurrentPrincipal,
  CurrentStore,
  RequirePermission,
  RequirePlatformRole,
  type AuthenticatedRequest,
  type Principal,
  type StoreAccess,
} from '../../platform/auth/access.decorators.js';
import { DisputesService } from './disputes.service.js';
import { MediaService } from './media.service.js';

const uuidParam = z.uuid();

@ApiTags('Media')
@Controller({ path: 'stores/:storeId/products/:productId/media', version: '1' })
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @RequirePermission('store.read')
  @Get()
  @ApiOperation({ summary: "A product's photos and videos, in order, with short-lived links" })
  list(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<MediaItem[]> {
    return this.media.list(principal, access, productId);
  }

  @RequirePermission('catalog.write')
  @Post('uploads')
  @ApiOperation({
    summary: 'Start a photo or video upload. The AI disclosure is required and has no default.',
  })
  createUpload(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Body({ schema: createMediaUploadSchema }) body: CreateMediaUpload,
  ): Promise<MediaUploadTicket> {
    return this.media.createUpload(principal, access, productId, body);
  }

  @RequirePermission('catalog.write')
  @Post(':mediaId/complete')
  @HttpCode(202)
  @ApiOperation({ summary: 'Confirm an upload; it is checked and processed in the background' })
  complete(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Param('mediaId', { schema: uuidParam }) mediaId: string,
  ): Promise<MediaItem> {
    return this.media.completeUpload(principal, access, productId, mediaId);
  }

  @RequirePermission('catalog.write')
  @Put('order')
  @ApiOperation({ summary: 'Set the order of all of the product media at once' })
  reorder(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Body({ schema: reorderMediaSchema }) body: ReorderMedia,
  ): Promise<MediaItem[]> {
    return this.media.reorder(principal, access, productId, body);
  }

  @RequirePermission('store.read')
  @Get(':mediaId')
  @ApiOperation({ summary: 'One photo or video, for following its processing' })
  get(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Param('mediaId', { schema: uuidParam }) mediaId: string,
  ): Promise<MediaItem> {
    return this.media.get(principal, access, productId, mediaId);
  }

  @RequirePermission('catalog.write')
  @Patch(':mediaId')
  @ApiOperation({ summary: 'Change the AI disclosure or the alternative text' })
  update(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Param('mediaId', { schema: uuidParam }) mediaId: string,
    @Body({ schema: updateMediaSchema }) body: UpdateMedia,
  ): Promise<MediaItem> {
    return this.media.update(principal, access, productId, mediaId, body);
  }

  @RequirePermission('catalog.write')
  @Delete(':mediaId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a photo or video. A published product keeps one photo.' })
  remove(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Param('mediaId', { schema: uuidParam }) mediaId: string,
  ): Promise<void> {
    return this.media.remove(principal, access, productId, mediaId);
  }
}

@ApiTags('Admin')
@Controller({ path: 'admin/disputes', version: '1' })
export class DisputesController {
  constructor(private readonly disputes: DisputesService) {}

  @RequirePlatformRole('REVIEWER')
  @Get()
  @ApiOperation({ summary: 'AI-disclosure disputes, oldest open first' })
  list(
    @CurrentPrincipal() principal: Principal,
    @Req() request: AuthenticatedRequest,
    @Query('status', { schema: disputeStatusSchema.default('OPEN') }) status: DisputeStatus,
  ): Promise<DisputeSummary[]> {
    return this.disputes.list(
      principal,
      status,
      typeof request.id === 'string' ? request.id : undefined,
    );
  }

  @RequirePlatformRole('REVIEWER')
  @Post(':disputeId/resolve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Uphold (correcting the disclosure) or dismiss, with a reason' })
  resolve(
    @CurrentPrincipal() principal: Principal,
    @Req() request: AuthenticatedRequest,
    @Param('disputeId', { schema: uuidParam }) disputeId: string,
    @Body({ schema: resolveDisputeSchema }) body: ResolveDispute,
  ): Promise<DisputeSummary> {
    return this.disputes.resolve(
      principal,
      disputeId,
      body,
      typeof request.id === 'string' ? request.id : undefined,
    );
  }
}
