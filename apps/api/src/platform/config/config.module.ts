import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Global, Inject, Module } from '@nestjs/common';
import { Env, parseEnv } from './env.js';

export const APP_ENV = Symbol('APP_ENV');
export const InjectEnv = () => Inject(APP_ENV);

/** Local development reads the root `.env`. Deployed environments inject real variables. */
export function loadEnv(): Env {
  const rootEnv = resolve(import.meta.dirname, '../../../../../.env');
  if (process.env['NODE_ENV'] !== 'production' && existsSync(rootEnv)) {
    process.loadEnvFile(rootEnv);
  }
  return parseEnv(process.env);
}

@Global()
@Module({
  providers: [{ provide: APP_ENV, useFactory: loadEnv }],
  exports: [APP_ENV],
})
export class ConfigModule {}
