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
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  addressInputSchema,
  deleteAccountSchema,
  profileUpdateSchema,
  savedLookInputSchema,
  wishlistAddSchema,
  type AddressInput,
  type CustomerAddress,
  type CustomerDataExport,
  type ProfileUpdate,
  type SavedLook,
  type SavedLookInput,
  type Wishlist,
  type WishlistAdd,
} from '@zewarhub/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import {
  Authenticated,
  CurrentPrincipal,
  type AuthenticatedRequest,
  type Principal,
} from '../../platform/auth/access.decorators.js';
import { AccountService } from './account.service.js';

const uuidParam = z.uuid();
const requestIdOf = (request: AuthenticatedRequest) =>
  typeof request.id === 'string' ? request.id : undefined;

/**
 * The signed-in customer's own account. Every route acts on the caller alone: there is no user ID
 * in any path, so one customer can never name another's records.
 */
@ApiTags('Account')
@Controller({ path: 'me', version: '1' })
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Authenticated()
  @Patch()
  @ApiOperation({ summary: 'Change your name or language' })
  update(
    @CurrentPrincipal() principal: Principal,
    @Body({ schema: profileUpdateSchema }) input: ProfileUpdate,
  ) {
    return this.account.updateProfile(principal, input);
  }

  @Authenticated()
  @Get('addresses')
  @ApiOperation({ summary: 'Your delivery addresses, default first' })
  addresses(@CurrentPrincipal() principal: Principal): Promise<CustomerAddress[]> {
    return this.account.addresses(principal);
  }

  @Authenticated()
  @Post('addresses')
  @ApiOperation({ summary: 'Add a delivery address (up to 10)' })
  addAddress(
    @CurrentPrincipal() principal: Principal,
    @Body({ schema: addressInputSchema }) input: AddressInput,
  ): Promise<CustomerAddress> {
    return this.account.addAddress(principal, input);
  }

  @Authenticated()
  @Put('addresses/:addressId')
  @ApiOperation({ summary: 'Change a delivery address' })
  updateAddress(
    @CurrentPrincipal() principal: Principal,
    @Param('addressId', { schema: uuidParam }) addressId: string,
    @Body({ schema: addressInputSchema }) input: AddressInput,
  ): Promise<CustomerAddress> {
    return this.account.updateAddress(principal, addressId, input);
  }

  @Authenticated()
  @Delete('addresses/:addressId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a delivery address' })
  removeAddress(
    @CurrentPrincipal() principal: Principal,
    @Param('addressId', { schema: uuidParam }) addressId: string,
  ): Promise<void> {
    return this.account.removeAddress(principal, addressId);
  }

  @Authenticated()
  @Get('wishlist')
  @ApiOperation({ summary: 'Saved pieces, newest first' })
  wishlist(@CurrentPrincipal() principal: Principal): Promise<Wishlist> {
    return this.account.wishlist(principal);
  }

  @Authenticated()
  @Post('wishlist')
  @HttpCode(204)
  @ApiOperation({ summary: 'Save a piece that is on sale. Saving it again changes nothing.' })
  save(
    @CurrentPrincipal() principal: Principal,
    @Body({ schema: wishlistAddSchema }) input: WishlistAdd,
  ): Promise<void> {
    return this.account.addToWishlist(principal, input);
  }

  @Authenticated()
  @Delete('wishlist/:productId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a saved piece' })
  unsave(
    @CurrentPrincipal() principal: Principal,
    @Param('productId', { schema: uuidParam }) productId: string,
  ): Promise<void> {
    return this.account.removeFromWishlist(principal, productId);
  }

  @Authenticated()
  @Get('looks')
  @ApiOperation({ summary: 'Saved looks, newest first' })
  looks(@CurrentPrincipal() principal: Principal): Promise<SavedLook[]> {
    return this.account.looks(principal);
  }

  @Authenticated()
  @Post('looks')
  @ApiOperation({ summary: 'Save a look from pieces on sale' })
  createLook(
    @CurrentPrincipal() principal: Principal,
    @Body({ schema: savedLookInputSchema }) input: SavedLookInput,
  ): Promise<{ id: string }> {
    return this.account.createLook(principal, input);
  }

  @Authenticated()
  @Delete('looks/:lookId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a saved look' })
  removeLook(
    @CurrentPrincipal() principal: Principal,
    @Param('lookId', { schema: uuidParam }) lookId: string,
  ): Promise<void> {
    return this.account.removeLook(principal, lookId);
  }

  @Authenticated()
  @Get('export')
  @ApiOperation({ summary: 'Download everything ZewarHub holds about you, as JSON' })
  async export(
    @CurrentPrincipal() principal: Principal,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CustomerDataExport> {
    const data = await this.account.exportData(principal, requestIdOf(request));
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="zewarhub-data-${data.exportedAt.slice(0, 10)}.json"`,
    );
    response.setHeader('Cache-Control', 'no-store');
    return data;
  }

  @Authenticated()
  @Post('delete')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete your account for good. Needs a sign-in in the last 10 minutes.',
  })
  async remove(
    @CurrentPrincipal() principal: Principal,
    @Body({ schema: deleteAccountSchema }) _input: { confirm: string },
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.account.deleteAccount(principal, requestIdOf(request));
    // The session row is gone already; clearing the cookies tidies up the browser too.
    response.setHeader('Clear-Site-Data', '"cookies"');
  }
}
