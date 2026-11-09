import { Processor, WorkerHost } from '@nestjs/bullmq';
import { storeScreenPayloadSchema } from '@zewarhub/contracts';
import { Job } from 'bullmq';
import { ScreeningService } from './screening.service.js';

/** Runs screening in the background after a submission, a staff request or a proven domain. */
@Processor('screening')
export class ScreeningProcessor extends WorkerHost {
  constructor(private readonly screening: ScreeningService) {
    super();
  }

  async process(job: Job): Promise<{ version: number | null }> {
    if (job.name !== 'store.screen') throw new Error(`Unsupported job: ${job.name}`);
    const { storeId, trigger } = storeScreenPayloadSchema.parse(job.data);
    // A redelivered job adds another version, which is harmless: assessments are append-only.
    const result = await this.screening.screen(storeId, trigger);
    return { version: result?.version ?? null };
  }
}
