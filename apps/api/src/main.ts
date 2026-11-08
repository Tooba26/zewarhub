import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { configureApp } from './configure-app.js';
import { APP_ENV } from './platform/config/config.module.js';
import type { Env } from './platform/config/env.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
app.useLogger(app.get(Logger));

const env = app.get<Env>(APP_ENV);
await configureApp(app, env);

await app.listen(env.API_PORT, '0.0.0.0');
app.get(Logger).log(`API listening on port ${env.API_PORT}`);
