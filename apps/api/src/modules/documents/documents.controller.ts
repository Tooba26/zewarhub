import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createUploadSchema,
  type CreateUpload,
  type DownloadLink,
  type FileSummary,
  type UploadTicket,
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
import { DocumentsService } from './documents.service.js';

const uuidParam = z.uuid();

@ApiTags('Documents')
@Controller({ path: 'stores/:storeId/files', version: '1' })
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @RequirePermission('documents.manage')
  @Post()
  @ApiOperation({
    summary: 'Start an upload. Returns a short-lived form for uploading to storage.',
  })
  create(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: createUploadSchema }) body: CreateUpload,
  ): Promise<UploadTicket> {
    return this.documents.createUpload(principal, access, body);
  }

  @RequirePermission('documents.manage')
  @Post(':fileId/complete')
  @HttpCode(202)
  @ApiOperation({ summary: 'Report an upload as finished, so the file is checked' })
  complete(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('fileId', { schema: uuidParam }) fileId: string,
  ): Promise<FileSummary> {
    return this.documents.completeUpload(principal, access, fileId);
  }

  @RequirePermission('documents.read')
  @Get()
  @ApiOperation({ summary: "The store's documents and their check status" })
  list(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<FileSummary[]> {
    return this.documents.list(principal, access);
  }

  @RequirePermission('documents.read')
  @Get(':fileId')
  @ApiOperation({ summary: 'One document and its check status' })
  get(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('fileId', { schema: uuidParam }) fileId: string,
  ): Promise<FileSummary> {
    return this.documents.get(principal, access, fileId);
  }

  @RequirePermission('documents.manage')
  @Delete(':fileId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a document. Its stored copy is deleted.' })
  async remove(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('fileId', { schema: uuidParam }) fileId: string,
  ): Promise<void> {
    await this.documents.remove(principal, access, fileId);
  }

  @RequirePermission('documents.read')
  @Post(':fileId/link')
  @HttpCode(200)
  @ApiOperation({
    summary: 'A download link that works for about a minute. Every request is logged.',
  })
  link(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('fileId', { schema: uuidParam }) fileId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<DownloadLink> {
    return this.documents.ownerLink(principal, access, fileId, request.ip);
  }
}

@ApiTags('Admin')
@Controller({ path: 'admin/stores/:storeId/files', version: '1' })
export class AdminDocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @RequirePlatformRole('REVIEWER')
  @Post(':fileId/link')
  @HttpCode(200)
  @ApiOperation({ summary: 'Staff view of a document. A reason is required and logged.' })
  link(
    @CurrentPrincipal() principal: Principal,
    @Param('storeId', { schema: uuidParam }) storeId: string,
    @Param('fileId', { schema: uuidParam }) fileId: string,
    @Query('reason', { schema: z.string().trim().min(5).max(200) }) reason: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<DownloadLink> {
    return this.documents.staffLink(
      principal,
      storeId,
      fileId,
      reason,
      request.ip,
      typeof request.id === 'string' ? request.id : undefined,
    );
  }
}
