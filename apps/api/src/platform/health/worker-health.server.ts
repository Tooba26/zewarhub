import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { ReadinessService } from './readiness.service.js';

/** The worker has no API surface, so probes get a minimal, dedicated HTTP server. */
@Injectable()
export class WorkerHealthServer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(WorkerHealthServer.name);
  private server: Server | undefined;

  constructor(
    private readonly readiness: ReadinessService,
    @InjectEnv() private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    this.server = createServer((req, res) => {
      const respond = (status: number, body: object) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };

      if (req.url === '/health/live') {
        respond(200, { status: 'ok' });
      } else if (req.url === '/health/ready') {
        void this.readiness.all().then((checks) => {
          const ok = Object.values(checks).every(Boolean);
          respond(ok ? 200 : 503, { status: ok ? 'ok' : 'error', checks });
        });
      } else {
        respond(404, { status: 'not_found' });
      }
    });
    // Port 0 lets the system choose a free port, which tests use so parallel workers never clash.
    this.server.listen(this.env.WORKER_HEALTH_PORT, () => {
      const { port } = this.server?.address() as AddressInfo;
      this.logger.log(`Worker health server on port ${String(port)}`);
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await new Promise<void>((resolve) => {
      if (this.server)
        this.server.close(() => {
          resolve();
        });
      else resolve();
    });
  }
}
