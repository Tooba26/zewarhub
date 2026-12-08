import { Module } from '@nestjs/common';
import { APP_ENV } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { ClamdScanner, EicarOnlyScanner } from '../../platform/scanning/scanner.js';
import { AI_MEDIA_DETECTOR, MockDetector, NoDetector } from '../media/detector.js';
import { MediaPipeline } from '../media/media-pipeline.js';
import { TryOnPipeline } from '../try-on/try-on.pipeline.js';
import {
  FileScanProcessor,
  MALWARE_SCANNER,
  MEDIA_PIPELINE,
  TRY_ON_PIPELINE,
} from './file-scan.processor.js';

/** Runs in the worker only. */
@Module({
  providers: [
    FileScanProcessor,
    MediaPipeline,
    { provide: MEDIA_PIPELINE, useExisting: MediaPipeline },
    TryOnPipeline,
    { provide: TRY_ON_PIPELINE, useExisting: TryOnPipeline },
    {
      provide: MALWARE_SCANNER,
      inject: [APP_ENV],
      useFactory: (env: Env) =>
        env.MALWARE_SCANNER === 'clamd'
          ? new ClamdScanner(env.CLAMD_HOST, env.CLAMD_PORT)
          : new EicarOnlyScanner(),
    },
    {
      provide: AI_MEDIA_DETECTOR,
      inject: [APP_ENV],
      useFactory: (env: Env) =>
        env.AI_MEDIA_DETECTOR === 'mock' ? new MockDetector() : new NoDetector(),
    },
  ],
  // Outfit photos (M15) go through the same scanner.
  exports: [MALWARE_SCANNER],
})
export class FileScanModule {}
