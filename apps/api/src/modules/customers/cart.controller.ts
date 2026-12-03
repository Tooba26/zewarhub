import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { cartAddSchema, cartQuantitySchema, type Cart, type CartAdd } from '@zewarhub/contracts';
import { z } from 'zod';
import {
  Authenticated,
  CurrentPrincipal,
  type Principal,
} from '../../platform/auth/access.decorators.js';
import { CartService } from './cart.service.js';

const uuidParam = z.uuid();

/** The signed-in customer's cart. Browsing needs no account; adding to a cart does. */
@ApiTags('Account')
@Controller({ path: 'me/cart', version: '1' })
export class CartController {
  constructor(private readonly carts: CartService) {}

  @Authenticated()
  @Get()
  @ApiOperation({ summary: 'Your cart, grouped by store, with today’s prices and stock' })
  get(@CurrentPrincipal() principal: Principal): Promise<Cart> {
    return this.carts.cart(principal);
  }

  @Authenticated()
  @Post()
  @HttpCode(204)
  @ApiOperation({ summary: 'Add a piece that is on sale and in stock' })
  add(
    @CurrentPrincipal() principal: Principal,
    @Body({ schema: cartAddSchema }) input: CartAdd,
  ): Promise<void> {
    return this.carts.add(principal, input);
  }

  @Authenticated()
  @Put(':variantId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Change how many (1 to 10)' })
  quantity(
    @CurrentPrincipal() principal: Principal,
    @Param('variantId', { schema: uuidParam }) variantId: string,
    @Body({ schema: cartQuantitySchema }) input: { quantity: number },
  ): Promise<void> {
    return this.carts.setQuantity(principal, variantId, input.quantity);
  }

  @Authenticated()
  @Delete(':variantId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a piece from the cart' })
  remove(
    @CurrentPrincipal() principal: Principal,
    @Param('variantId', { schema: uuidParam }) variantId: string,
  ): Promise<void> {
    return this.carts.remove(principal, variantId);
  }
}
