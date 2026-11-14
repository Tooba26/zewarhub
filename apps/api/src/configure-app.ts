import { INestApplication, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { originCheck } from './platform/auth/origin-check.js';
import { Env } from './platform/config/env.js';
import { buildOpenApiDocument, DOCS_PATH } from './platform/openapi/openapi.js';

// JSON APIs load nothing, so everything can be denied.
const apiHelmet = helmet({
  contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"] } },
});

// Swagger UI is a small web page with its own assets and inline styles.
const docsHelmet = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
    },
  },
});

/** Everything that must be identical in production and in integration tests. */
export async function configureApp(app: NestExpressApplication, env: Env): Promise<void> {
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.use((req: Request, res: Response, next: NextFunction) => {
    const isDocs = env.NODE_ENV !== 'production' && req.path.startsWith(`/${DOCS_PATH}`);
    (isDocs ? docsHelmet : apiHelmet)(req, res, next);
  });
  app.use(originCheck(env.WEB_ORIGIN));
  // CSV imports arrive as text. Every other body stays JSON with the default size limit.
  app.useBodyParser('text', { type: 'text/csv', limit: '1100kb' });
  app.enableVersioning({ type: VersioningType.URI });
  app.enableShutdownHooks();

  if (env.NODE_ENV !== 'production') {
    const document = await buildOpenApiDocument(app);
    SwaggerModule.setup(DOCS_PATH, app as INestApplication, () => document);
  }
}
