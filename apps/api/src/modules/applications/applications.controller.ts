import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  APPEAL_STATUSES,
  createAppealSchema,
  decideAppealSchema,
  queueFilterSchema,
  type Appeal,
  type AppealStatus,
  type CreateAppeal,
  type DecideAppeal,
  type StaffAppeal,
  revealSchema,
  reviewNoteInputSchema,
  sensitiveFieldSchema,
  staffTransitionSchema,
  submitApplicationSchema,
  updateApplicationSchema,
  type Application,
  type QueueCounts,
  type ReviewCase,
  type ReviewNote,
  type ReviewNoteInput,
  type ReviewQueueItem,
  type SensitiveField,
  type StaffTransition,
  type StoreStatus,
  type SubmitApplication,
  type UpdateApplication,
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
import { AppealsService } from './appeals.service.js';
import { ApplicationsService } from './applications.service.js';
import { ReviewService } from './review.service.js';

const uuidParam = z.uuid();
const requestIdOf = (request: AuthenticatedRequest) =>
  typeof request.id === 'string' ? request.id : undefined;

@ApiTags('Application')
@Controller({ path: 'stores/:storeId/application', version: '1' })
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @RequirePermission('application.read')
  @Get()
  @ApiOperation({ summary: 'The store application, its status and what is still missing' })
  get(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<Application> {
    return this.applications.get(principal, access);
  }

  @RequirePermission('application.manage')
  @Patch()
  @ApiOperation({ summary: 'Save part of the application. Only while it is with the seller.' })
  update(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: updateApplicationSchema }) body: UpdateApplication,
  ): Promise<Application> {
    return this.applications.update(principal, access, body);
  }

  @RequirePermission('application.manage')
  @Post('submit')
  @HttpCode(200)
  @ApiOperation({ summary: 'Submit for review. Refused with a list of issues if incomplete.' })
  submit(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: submitApplicationSchema }) body: SubmitApplication,
  ): Promise<Application> {
    return this.applications.submit(principal, access, body);
  }
}

@ApiTags('Application')
@Controller({ path: 'stores/:storeId/appeals', version: '1' })
export class AppealsController {
  constructor(private readonly appeals: AppealsService) {}

  @RequirePermission('application.manage')
  @Post()
  @ApiOperation({ summary: 'Appeal the latest rejection or suspension. One appeal per decision.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: createAppealSchema }) body: CreateAppeal,
  ): Promise<Appeal> {
    return this.appeals.create(principal, access, body);
  }
}

@ApiTags('Admin')
@Controller({ path: 'admin/appeals', version: '1' })
export class AdminAppealsController {
  constructor(private readonly appeals: AppealsService) {}

  @RequirePlatformRole('REVIEWER')
  @Get()
  @ApiOperation({ summary: 'Appeals by status, oldest open first' })
  list(
    @CurrentPrincipal() principal: Principal,
    @Query('status', { schema: z.enum(APPEAL_STATUSES).default('OPEN') }) status: AppealStatus,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ items: StaffAppeal[]; open: number }> {
    return this.appeals.list(principal, status, requestIdOf(request));
  }

  @RequirePlatformRole('ADMIN')
  @Post(':appealId/decide')
  @HttpCode(200)
  @ApiOperation({ summary: 'Grant (reopens the review) or deny an appeal, with a response' })
  decide(
    @CurrentPrincipal() principal: Principal,
    @Param('appealId', { schema: uuidParam }) appealId: string,
    @Body({ schema: decideAppealSchema }) body: DecideAppeal,
    @Req() request: AuthenticatedRequest,
  ): Promise<Appeal> {
    return this.appeals.decide(principal, appealId, body, requestIdOf(request));
  }
}

/** Platform staff. Reviewers see and request; only admins decide. Two-step verification is required. */
@ApiTags('Admin')
@Controller({ path: 'admin', version: '1' })
export class ReviewController {
  constructor(private readonly review: ReviewService) {}

  @RequirePlatformRole('REVIEWER')
  @Get('review-queue')
  @ApiOperation({ summary: 'Stores in one status, oldest first, with counts for every status' })
  queue(
    @CurrentPrincipal() principal: Principal,
    @Query('status', { schema: queueFilterSchema.default('SUBMITTED') }) status: StoreStatus,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ items: ReviewQueueItem[]; counts: QueueCounts }> {
    return this.review.queue(principal, status, requestIdOf(request));
  }

  @RequirePlatformRole('REVIEWER')
  @Get('stores/:storeId/review')
  @ApiOperation({ summary: 'One review case: submission, documents, history, requests and notes' })
  getCase(
    @CurrentPrincipal() principal: Principal,
    @Param('storeId', { schema: uuidParam }) storeId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<ReviewCase> {
    return this.review.getCase(principal, storeId, requestIdOf(request));
  }

  @RequirePlatformRole('REVIEWER')
  @Post('stores/:storeId/transitions')
  @HttpCode(200)
  @ApiOperation({ summary: 'Change a store status. Decisions need an admin and a reason.' })
  transition(
    @CurrentPrincipal() principal: Principal,
    @Param('storeId', { schema: uuidParam }) storeId: string,
    @Body({ schema: staffTransitionSchema }) body: StaffTransition,
    @Req() request: AuthenticatedRequest,
  ): Promise<ReviewCase> {
    return this.review.transition(principal, storeId, body, requestIdOf(request));
  }

  @RequirePlatformRole('REVIEWER')
  @Post('stores/:storeId/notes')
  @ApiOperation({ summary: 'Add an internal note. Sellers never see notes.' })
  addNote(
    @CurrentPrincipal() principal: Principal,
    @Param('storeId', { schema: uuidParam }) storeId: string,
    @Body({ schema: reviewNoteInputSchema }) body: ReviewNoteInput,
    @Req() request: AuthenticatedRequest,
  ): Promise<ReviewNote> {
    return this.review.addNote(principal, storeId, body.body, requestIdOf(request));
  }

  @RequirePlatformRole('REVIEWER')
  @Post('stores/:storeId/sensitive/:field/reveal')
  @HttpCode(200)
  @ApiOperation({ summary: 'Show a full CNIC or NTN. The reason is logged.' })
  reveal(
    @CurrentPrincipal() principal: Principal,
    @Param('storeId', { schema: uuidParam }) storeId: string,
    @Param('field', { schema: sensitiveFieldSchema }) field: SensitiveField,
    @Body({ schema: revealSchema }) body: { reason: string },
    @Req() request: AuthenticatedRequest,
  ): Promise<{ value: string }> {
    return this.review.reveal(principal, storeId, field, body.reason, requestIdOf(request));
  }
}
