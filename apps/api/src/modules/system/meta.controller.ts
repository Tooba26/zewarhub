import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { apiMetaSchema, type ApiMeta } from '@zewarhub/contracts';
import { z } from 'zod';
import { Public } from '../../platform/auth/access.decorators.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';

@ApiTags('System')
@Controller({ path: 'meta', version: '1' })
export class MetaController {
  constructor(@InjectEnv() private readonly env: Env) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'API identity and release' })
  @ApiOkResponse({
    description: 'API metadata',
    schema: z.toJSONSchema(apiMetaSchema, { target: 'openapi-3.0' }) as object,
  })
  get(): ApiMeta {
    return { service: 'zewarhub-api', apiVersion: 'v1', release: this.env.RELEASE };
  }
}
