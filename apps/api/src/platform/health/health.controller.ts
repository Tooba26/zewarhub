import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { HealthCheck, HealthCheckService, HealthIndicatorService } from '@nestjs/terminus';
import { Public } from '../auth/access.decorators.js';
import { ReadinessService } from './readiness.service.js';

@ApiTags('Operations')
@Public()
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly readiness: ReadinessService,
  ) {}

  /** Answers whether the process is running. It must not depend on anything external. */
  @Get('live')
  @ApiOperation({ summary: 'Liveness probe' })
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** Answers whether the process can serve traffic right now. */
  @Get('ready')
  @HealthCheck()
  @ApiOperation({ summary: 'Readiness probe: database and Valkey' })
  ready() {
    return this.health.check([
      () => this.indicate('database', () => this.readiness.database()),
      () => this.indicate('valkey', () => this.readiness.valkeyPing()),
    ]);
  }

  private async indicate(key: string, check: () => Promise<boolean>) {
    const indicator = this.indicators.check(key);
    return (await check()) ? indicator.up() : indicator.down();
  }
}
