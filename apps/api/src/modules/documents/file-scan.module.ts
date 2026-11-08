import { Module } from '@nestjs/common';
import { APP_ENV } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { ClamdScanner, EicarOnlyScanner } from '../../platform/scanning/scanner.js';
import { FileScanProcessor, MALWARE_SCANNER } from './file-scan.processor.js';

/** Runs in the worker only. */
@Module({
  providers: [
    FileScanProcessor,
    {
      provide: MALWARE_SCANNER,
      inject: [APP_ENV],
      useFactory: (env: Env) =>
        env.MALWARE_SCANNER === 'clamd'
          ? new ClamdScanner(env.CLAMD_HOST, env.CLAMD_PORT)
          : new EicarOnlyScanner(),
    },
  ],
})
export class FileScanModule {}
