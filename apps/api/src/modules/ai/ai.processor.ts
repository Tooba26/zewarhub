import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import {
  aiReplyPayloadSchema,
  aiSuggestPayloadSchema,
  outfitAnalysePayloadSchema,
  outfitMatchPayloadSchema,
  styleProfilePayloadSchema,
} from '@zewarhub/contracts';
import { Job, Queue, UnrecoverableError } from 'bullmq';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { PermanentAiError } from './anthropic-provider.js';
import { AssistantRunner } from './assistant-runner.js';
import { SuggestionRunner } from './suggestion-runner.js';
import { OutfitRunner } from '../outfits/outfit.runner.js';
import { StyleProfileRunner } from '../style/style-profile.runner.js';

/** How often outfit photos past their time are deleted. */
const SWEEP_EVERY_MS = 15 * 60 * 1000;

/**
 * Answers and drafts on the `ai` queue, so slow model calls never hold an API request open. Two at
 * a time per worker keeps memory and the provider's rate limit in check.
 */
@Processor('ai', { concurrency: 2 })
export class AiProcessor extends WorkerHost implements OnApplicationBootstrap {
  constructor(
    private readonly assistant: AssistantRunner,
    private readonly suggestions: SuggestionRunner,
    private readonly styles: StyleProfileRunner,
    private readonly outfits: OutfitRunner,
    private readonly tenantDb: TenantDb,
    @InjectQueue('ai') private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'outfit-photo-sweep',
      { every: SWEEP_EVERY_MS },
      { name: 'outfit.sweep', data: {} },
    );
  }

  async process(job: Job): Promise<unknown> {
    const last = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    try {
      if (job.name === 'ai.reply') {
        const { messageId, storeId, locale } = aiReplyPayloadSchema.parse(job.data);
        try {
          return await this.assistant.answer(messageId, storeId, locale);
        } catch (error) {
          if (last || error instanceof PermanentAiError) {
            await this.tenantDb.run({ storeId }, (tx) =>
              tx.assistantMessage.updateMany({
                where: { id: messageId, storeId, status: 'PENDING' },
                data: { status: 'FAILED', completedAt: new Date() },
              }),
            );
          }
          throw error;
        }
      }
      if (job.name === 'ai.suggest') {
        const { generationId, storeId } = aiSuggestPayloadSchema.parse(job.data);
        try {
          return await this.suggestions.draft(generationId, storeId);
        } catch (error) {
          if (last || error instanceof PermanentAiError) {
            await this.tenantDb.run({ storeId }, (tx) =>
              tx.aiGeneration.updateMany({
                where: { id: generationId, storeId, status: 'PENDING' },
                data: { status: 'FAILED' },
              }),
            );
          }
          throw error;
        }
      }
      if (job.name === 'ai.style-profile') {
        const { storeId, productId, force } = styleProfilePayloadSchema.parse(job.data);
        try {
          return await this.styles.draft(storeId, productId, force);
        } catch (error) {
          if (last || error instanceof PermanentAiError) {
            // The rules and measured colours still apply; only the model's reading is missing.
            await this.styles.draftWithoutAi(storeId, productId);
          }
          throw error;
        }
      }
      if (job.name === 'ai.outfit-analyse') {
        const payload = outfitAnalysePayloadSchema.parse(job.data);
        try {
          return await this.outfits.analyse(payload);
        } catch (error) {
          if (last || error instanceof PermanentAiError) {
            // The description and the measured colours still say something without the model.
            await this.outfits
              .analyse(payload, false)
              .catch(() => this.outfits.failAnalysis(payload));
          }
          throw error;
        }
      }
      if (job.name === 'ai.outfit-match') {
        const payload = outfitMatchPayloadSchema.parse(job.data);
        try {
          return await this.outfits.match(payload);
        } catch (error) {
          if (last || error instanceof PermanentAiError) {
            // The rules alone still give a match, with their own reasons.
            await this.outfits.match(payload, false).catch(() => this.outfits.failMatch(payload));
          }
          throw error;
        }
      }
      if (job.name === 'outfit.sweep') return await this.outfits.sweep();
      throw new Error(`Unsupported job: ${job.name}`);
    } catch (error) {
      // A bad key or a rejected request will not get better with retries.
      if (error instanceof PermanentAiError) throw new UnrecoverableError(error.message);
      throw error;
    }
  }
}
