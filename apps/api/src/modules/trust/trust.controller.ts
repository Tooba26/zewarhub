import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createUploadSchema,
  metalRateInputSchema,
  platformSettingsSchema,
  pricingRuleSchema,
  storePoliciesSchema,
  verificationDecisionSchema,
  verificationInputSchema,
  type CreateUpload,
  type FileSummary,
  type MetalRate,
  type MetalRateInput,
  type PlatformSettings,
  type PricingRuleInput,
  type StorePolicies,
  type TrustScore,
  type UploadTicket,
  type VariantPricing,
  type VerificationDecision,
  type VerificationInput,
  type VerificationRecord,
} from '@zewarhub/contracts';
import { z } from 'zod';
import {
  CurrentPrincipal,
  CurrentStore,
  RequirePermission,
  RequirePlatformRole,
  type Principal,
  type StoreAccess,
} from '../../platform/auth/access.decorators.js';
import { DocumentsService } from '../documents/documents.service.js';
import { TrustService } from './trust.service.js';

const uuidParam = z.uuid();

@ApiTags('Trust and pricing')
@Controller({ path: 'stores/:storeId', version: '1' })
export class StoreTrustController {
  constructor(
    private readonly trust: TrustService,
    private readonly documents: DocumentsService,
  ) {}

  @RequirePermission('store.read')
  @Get('trust')
  @ApiOperation({ summary: 'The store’s trust score and the criteria behind it' })
  score(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<TrustScore> {
    return this.trust.trust(principal, access);
  }

  @RequirePermission('store.read')
  @Get('policies')
  @ApiOperation({ summary: 'Returns and delivery policies, or null' })
  policies(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<StorePolicies | null> {
    return this.trust.policies(principal, access);
  }

  @RequirePermission('store.update')
  @Put('policies')
  @ApiOperation({ summary: 'Save the returns and delivery policies shown to customers' })
  savePolicies(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: storePoliciesSchema }) input: StorePolicies,
  ): Promise<StorePolicies> {
    return this.trust.savePolicies(principal, access, input);
  }

  @RequirePermission('store.read')
  @Get('pricing/products/:productId')
  @ApiOperation({ summary: 'Each variant’s price, rate rule and latest calculation' })
  pricing(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<VariantPricing[]> {
    return this.trust.pricing(principal, access, productId);
  }

  @RequirePermission('catalog.write')
  @Put('pricing/products/:productId/variants/:variantId')
  @ApiOperation({
    summary: 'Set how a fine-jewellery variant follows the metal rate. Its price is recalculated.',
  })
  setRule(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Param('variantId', { schema: uuidParam }) variantId: string,
    @Body({ schema: pricingRuleSchema }) input: PricingRuleInput,
  ): Promise<VariantPricing[]> {
    return this.trust.setRule(principal, access, productId, variantId, input);
  }

  @RequirePermission('store.read')
  @Get('verifications/products/:productId')
  @ApiOperation({ summary: 'A product’s certificates and hallmarks, with who checked each' })
  verifications(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<VerificationRecord[]> {
    return this.trust.verifications(principal, access, productId);
  }

  @RequirePermission('catalog.write')
  @Post('verifications/products/:productId')
  @ApiOperation({ summary: 'Add a certificate or hallmark. It starts as declared by the seller.' })
  addVerification(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Body({ schema: verificationInputSchema }) input: VerificationInput,
  ): Promise<VerificationRecord> {
    return this.trust.addVerification(principal, access, productId, input);
  }

  @RequirePermission('catalog.write')
  @Delete('verifications/products/:productId/:verificationId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a certificate or hallmark record' })
  removeVerification(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Param('verificationId', { schema: uuidParam }) verificationId: string,
  ): Promise<void> {
    return this.trust.removeVerification(principal, access, productId, verificationId);
  }

  @RequirePermission('catalog.write')
  @Post('verifications/uploads')
  @ApiOperation({
    summary: 'Upload a certificate scan or hallmark photo. Checked like any document.',
  })
  upload(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: createUploadSchema.omit({ purpose: true }) })
    input: Omit<CreateUpload, 'purpose'>,
  ): Promise<UploadTicket> {
    return this.documents.createUpload(principal, access, {
      ...input,
      purpose: 'PRODUCT_VERIFICATION',
    });
  }

  @RequirePermission('catalog.write')
  @Post('verifications/uploads/:fileId/complete')
  @HttpCode(202)
  @ApiOperation({ summary: 'Report an upload as done; it is scanned in the background' })
  complete(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('fileId', { schema: uuidParam }) fileId: string,
  ): Promise<unknown> {
    return this.documents.completeUpload(principal, access, fileId);
  }

  @RequirePermission('catalog.write')
  @Get('verifications/uploads/:fileId')
  @ApiOperation({ summary: 'One uploaded document and its check status' })
  file(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('fileId', { schema: uuidParam }) fileId: string,
  ): Promise<FileSummary> {
    return this.documents.get(principal, access, fileId);
  }
}

@ApiTags('Admin')
@Controller({ path: 'admin', version: '1' })
export class AdminTrustController {
  constructor(private readonly trust: TrustService) {}

  @RequirePlatformRole('REVIEWER')
  @Get('pricing/settings')
  @ApiOperation({ summary: 'The tola and how old a rate may be before prices freeze' })
  settings(@CurrentPrincipal() principal: Principal): Promise<PlatformSettings> {
    return this.trust.settings(principal);
  }

  @RequirePlatformRole('ADMIN')
  @Put('pricing/settings')
  @ApiOperation({ summary: 'Change the settings. Stored weights never change. Audited.' })
  updateSettings(
    @CurrentPrincipal() principal: Principal,
    @Body({ schema: platformSettingsSchema }) input: PlatformSettings,
  ): Promise<PlatformSettings> {
    return this.trust.updateSettings(principal, input);
  }

  @RequirePlatformRole('REVIEWER')
  @Get('pricing/rates')
  @ApiOperation({ summary: 'Recent metal rates, newest first' })
  rates(@CurrentPrincipal() principal: Principal): Promise<MetalRate[]> {
    return this.trust.rates(principal);
  }

  @RequirePlatformRole('ADMIN')
  @Post('pricing/rates')
  @ApiOperation({ summary: 'Enter a rate for pure metal, per gram or per tola. Audited.' })
  addRate(
    @CurrentPrincipal() principal: Principal,
    @Body({ schema: metalRateInputSchema }) input: MetalRateInput,
  ): Promise<MetalRate[]> {
    return this.trust.addRate(principal, input);
  }

  @RequirePlatformRole('REVIEWER')
  @Get('verifications')
  @ApiOperation({ summary: 'Certificates and hallmarks with documents waiting for review' })
  queue(@CurrentPrincipal() principal: Principal) {
    return this.trust.verificationQueue(principal);
  }

  @RequirePlatformRole('REVIEWER')
  @Post('verifications/:verificationId/decision')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Mark a record as reviewed from its document, issuer-confirmed, or turned down',
  })
  decide(
    @CurrentPrincipal() principal: Principal,
    @Param('verificationId', { schema: uuidParam }) verificationId: string,
    @Body({ schema: verificationDecisionSchema }) input: VerificationDecision,
  ): Promise<VerificationRecord> {
    return this.trust.decideVerification(principal, verificationId, input);
  }
}
