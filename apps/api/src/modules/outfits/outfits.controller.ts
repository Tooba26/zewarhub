import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  OUTFIT_KEY_HEADER,
  confirmOutfitSchema,
  createOutfitSchema,
  saveOutfitLookSchema,
  type ConfirmOutfit,
  type CreateOutfit,
  type OutfitTicket,
  type OutfitView,
  type SaveOutfitLook,
} from '@zewarhub/contracts';
import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import {
  Authenticated,
  CurrentPrincipal,
  Public,
  type AuthenticatedRequest,
  type Principal,
} from '../../platform/auth/access.decorators.js';
import type { Auth } from '../../platform/auth/auth.js';
import { InjectAuth } from '../../platform/auth/auth.tokens.js';
import { hashOutfitKey } from './outfit-keys.js';
import { OutfitsService, type Viewer } from './outfits.service.js';

const uuidParam = z.uuid();
const KEY = /^[A-Za-z0-9_-]{20,100}$/;

/**
 * Outfit matching. Anyone may use it, with or without an account, so the routes are public; what
 * each caller can reach is decided by who they are. A signed-in customer reaches their own outfits.
 * A browser without an account reaches only the outfit whose key it holds, sent in a header and
 * compared by its hash. Anything else is "not found".
 */
@ApiTags('Outfits')
@Controller({ path: 'outfits', version: '1' })
export class OutfitsController {
  constructor(
    private readonly outfits: OutfitsService,
    @InjectAuth() private readonly auth: Auth,
  ) {}

  private guestKey(request: AuthenticatedRequest): string | undefined {
    const key = request.get(OUTFIT_KEY_HEADER);
    return key && KEY.test(key) ? hashOutfitKey(key) : undefined;
  }

  private async viewer(request: AuthenticatedRequest): Promise<Viewer> {
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    return { userId: session?.user.id, guestKey: this.guestKey(request) };
  }

  @Public()
  @Post()
  @ApiOperation({
    summary:
      'Start an outfit match from a photo, a description or both. Without an account it needs a CAPTCHA and returns a key for the `x-outfit-key` header. Limited per day.',
  })
  async create(
    @Body({ schema: createOutfitSchema }) input: CreateOutfit,
    @Req() request: AuthenticatedRequest,
  ): Promise<OutfitTicket> {
    const { userId } = await this.viewer(request);
    return this.outfits.create(userId, input, request.ip);
  }

  @Public()
  @Post(':outfitId/photo')
  @HttpCode(202)
  @ApiOperation({ summary: 'Say the photo has been uploaded, so it can be checked and read' })
  async uploaded(
    @Param('outfitId', { schema: uuidParam }) outfitId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<OutfitView> {
    return this.outfits.uploaded(await this.viewer(request), outfitId);
  }

  @Public()
  @Get(':outfitId')
  @ApiOperation({
    summary:
      'Your outfit: what was understood, what you confirmed, and the match with today’s prices and stock',
  })
  async get(
    @Param('outfitId', { schema: uuidParam }) outfitId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<OutfitView> {
    return this.outfits.get(await this.viewer(request), outfitId);
  }

  @Public()
  @Put(':outfitId/profile')
  @HttpCode(202)
  @ApiOperation({ summary: 'Confirm or correct what was understood, and match jewellery to it' })
  async confirm(
    @Param('outfitId', { schema: uuidParam }) outfitId: string,
    @Body({ schema: confirmOutfitSchema }) input: ConfirmOutfit,
    @Req() request: AuthenticatedRequest,
  ): Promise<OutfitView> {
    return this.outfits.confirm(await this.viewer(request), outfitId, input);
  }

  @Public()
  @Delete(':outfitId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete your outfit and its photo at once' })
  async remove(
    @Param('outfitId', { schema: uuidParam }) outfitId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    await this.outfits.remove(await this.viewer(request), outfitId);
  }

  @Authenticated()
  @Post(':outfitId/looks')
  @ApiOperation({
    summary: 'Save a look from the match to your account. Its photo is kept while the look is.',
  })
  saveLook(
    @CurrentPrincipal() principal: Principal,
    @Param('outfitId', { schema: uuidParam }) outfitId: string,
    @Body({ schema: saveOutfitLookSchema }) input: SaveOutfitLook,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ id: string }> {
    return this.outfits.saveLook(
      { userId: principal.userId, guestKey: this.guestKey(request) },
      outfitId,
      input,
    );
  }
}
