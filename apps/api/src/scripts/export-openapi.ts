import 'reflect-metadata';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { VersioningType } from '@nestjs/common';
import { AppModule } from '../app.module.js';
import { buildOpenApiDocument } from '../platform/openapi/openapi.js';

// Reading routes needs no dependency, so placeholders allow this to run without any services.
process.env['DATABASE_URL'] ??= 'postgresql://openapi:openapi@localhost:5432/openapi';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';

const app = await NestFactory.create(AppModule, { logger: false });
app.enableVersioning({ type: VersioningType.URI });

const target = resolve(import.meta.dirname, '../../../../docs/api/openapi.json');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify(buildOpenApiDocument(app), null, 2)}\n`);

await app.close();
