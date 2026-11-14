import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  askSchema,
  suggestionDecisionSchema,
  suggestionRequestSchema,
  summaryRequestSchema,
  type AiUsageToday,
  type AskInput,
  type AssistantThread,
  type AssistantThreadDetail,
  type ContentSuggestion,
  type SuggestionRequest,
  type SummaryRequest,
} from '@zewarhub/contracts';
import { z } from 'zod';
import {
  CurrentPrincipal,
  CurrentStore,
  RequirePermission,
  type Principal,
  type StoreAccess,
} from '../../platform/auth/access.decorators.js';
import { AiService } from './ai.service.js';

const uuidParam = z.uuid();

@ApiTags('AI')
@Controller({ path: 'stores/:storeId/ai', version: '1' })
export class AiController {
  constructor(private readonly ai: AiService) {}

  @RequirePermission('analytics.read')
  @Get('usage')
  @ApiOperation({ summary: 'Whether AI is on, and the store’s AI requests used today' })
  usage(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<AiUsageToday> {
    return this.ai.usage(principal, access);
  }

  @RequirePermission('analytics.read')
  @Get('threads')
  @ApiOperation({ summary: 'Your conversations with the assistant in this store, newest first' })
  threads(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<AssistantThread[]> {
    return this.ai.threads(principal, access);
  }

  @RequirePermission('analytics.read')
  @Post('threads')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Start a conversation with a question. The answer is written in the background.',
  })
  start(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: askSchema }) input: AskInput,
  ): Promise<AssistantThreadDetail> {
    return this.ai.ask(principal, access, null, input);
  }

  @RequirePermission('analytics.read')
  @Get('threads/:threadId')
  @ApiOperation({ summary: 'One conversation, with its answers and the figures they used' })
  thread(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('threadId', { schema: uuidParam }) threadId: string,
  ): Promise<AssistantThreadDetail> {
    return this.ai.thread(principal, access, threadId);
  }

  @RequirePermission('analytics.read')
  @Post('threads/:threadId/messages')
  @HttpCode(202)
  @ApiOperation({ summary: 'Ask a follow-up question. 409 while the last one is being answered.' })
  ask(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('threadId', { schema: uuidParam }) threadId: string,
    @Body({ schema: askSchema }) input: AskInput,
  ): Promise<AssistantThreadDetail> {
    return this.ai.ask(principal, access, threadId, input);
  }

  @RequirePermission('analytics.read')
  @Post('summaries')
  @HttpCode(202)
  @ApiOperation({ summary: 'A written summary of a period, with every figure checked' })
  summarise(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: summaryRequestSchema }) input: SummaryRequest,
  ): Promise<AssistantThreadDetail> {
    return this.ai.summarise(principal, access, input);
  }
}

@ApiTags('AI')
@Controller({ path: 'stores/:storeId/ai/products/:productId/suggestions', version: '1' })
export class ProductSuggestionsController {
  constructor(private readonly ai: AiService) {}

  @RequirePermission('catalog.write')
  @Post()
  @HttpCode(202)
  @ApiOperation({
    summary: 'Draft titles, descriptions, tags or Urdu text. Nothing changes until accepted.',
  })
  request(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Body({ schema: suggestionRequestSchema }) input: SuggestionRequest,
  ): Promise<ContentSuggestion> {
    return this.ai.requestSuggestion(principal, access, productId, input);
  }

  @RequirePermission('catalog.write')
  @Get('latest')
  @ApiOperation({ summary: 'The most recent draft for this product, or null' })
  latest(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<ContentSuggestion | null> {
    return this.ai.latestSuggestion(principal, access, productId);
  }

  @RequirePermission('catalog.write')
  @Post(':suggestionId/decision')
  @HttpCode(200)
  @ApiOperation({ summary: 'Accept (to fill the editor) or reject a ready draft' })
  decide(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('productId', { schema: uuidParam }) productId: string,
    @Param('suggestionId', { schema: uuidParam }) suggestionId: string,
    @Body({ schema: suggestionDecisionSchema }) input: { decision: 'ACCEPTED' | 'REJECTED' },
  ): Promise<ContentSuggestion> {
    return this.ai.decide(principal, access, productId, suggestionId, input.decision);
  }
}
