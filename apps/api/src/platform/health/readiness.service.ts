import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { parseValkeyUrl } from '../queue/connection.js';
import { withTimeout } from '../timeout.js';

const CHECK_TIMEOUT_MS = 2000;

/** Dependency checks shared by the API's and the worker's readiness endpoints. */
@Injectable()
export class ReadinessService implements OnModuleDestroy {
  private readonly logger = new Logger(ReadinessService.name);
  private readonly valkey: Redis;

  constructor(
    private readonly prisma: PrismaService,
    @InjectEnv() env: Env,
  ) {
    // Fail fast rather than queueing commands, so an outage shows as "down" immediately.
    this.valkey = new Redis({
      ...parseValkeyUrl(env.VALKEY_URL),
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: CHECK_TIMEOUT_MS,
    });
    // Without a listener, ioredis logs connection errors to stderr on its own.
    this.valkey.on('error', (error: Error) => {
      this.logger.debug({ err: error }, 'Valkey health connection error');
    });
  }

  async database(): Promise<boolean> {
    return this.attempt('database', () => this.prisma.$queryRaw`SELECT 1`);
  }

  async valkeyPing(): Promise<boolean> {
    return this.attempt('valkey', async () => {
      if (this.valkey.status === 'wait' || this.valkey.status === 'end') {
        await this.valkey.connect();
      }
      await this.valkey.ping();
    });
  }

  async all(): Promise<Record<'database' | 'valkey', boolean>> {
    const [database, valkey] = await Promise.all([this.database(), this.valkeyPing()]);
    return { database, valkey };
  }

  onModuleDestroy(): void {
    this.valkey.disconnect();
  }

  private async attempt(name: string, check: () => Promise<unknown>): Promise<boolean> {
    try {
      await withTimeout(check(), CHECK_TIMEOUT_MS);
      return true;
    } catch (error) {
      // Details go to the logs only. Probes are public and must not reveal infrastructure.
      this.logger.warn({ err: error, dependency: name }, 'Readiness check failed');
      return false;
    }
  }
}
