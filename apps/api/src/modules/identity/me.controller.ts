import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { meSchema, type Me } from '@zewarhub/contracts';
import { z } from 'zod';
import {
  Authenticated,
  CurrentPrincipal,
  type Principal,
} from '../../platform/auth/access.decorators.js';
import { AccountService } from '../customers/account.service.js';

@ApiTags('Identity')
@Controller({ path: 'me', version: '1' })
export class MeController {
  constructor(private readonly account: AccountService) {}

  @Authenticated()
  @Get()
  @ApiOperation({ summary: 'The signed-in user' })
  @ApiOkResponse({
    description: 'The signed-in user',
    schema: z.toJSONSchema(meSchema, { target: 'openapi-3.0' }) as object,
  })
  get(@CurrentPrincipal() principal: Principal): Promise<Me> {
    return this.account.me(principal);
  }
}
