import { Module } from '@nestjs/common';
import { APP_ENV } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { AiController, ProductSuggestionsController } from './ai.controller.js';
import { AiProcessor } from './ai.processor.js';
import { AiService } from './ai.service.js';
import { AnthropicProvider } from './anthropic-provider.js';
import { AssistantRunner } from './assistant-runner.js';
import { MockProvider } from './mock-provider.js';
import { AI_PROVIDER, type AiProvider } from './provider.js';
import { SuggestionRunner } from './suggestion-runner.js';
import { FileScanModule } from '../documents/file-scan.module.js';
import { OutfitRunner } from '../outfits/outfit.runner.js';
import { StyleProfileRunner } from '../style/style-profile.runner.js';

/**
 * The configured provider. With `none` there is no provider: requests are refused before they are
 * queued, so this factory is only reached in the worker when AI is on.
 */
const provider = {
  provide: AI_PROVIDER,
  inject: [APP_ENV],
  useFactory: (env: Env): AiProvider =>
    env.AI_PROVIDER === 'anthropic' && env.ANTHROPIC_API_KEY
      ? new AnthropicProvider(env.ANTHROPIC_API_KEY, env.AI_MODEL, env.AI_EFFORT)
      : new MockProvider(),
};

/** Questions, summaries and suggestions, in the API. Nothing here calls a model. */
@Module({
  controllers: [AiController, ProductSuggestionsController],
  providers: [AiService],
})
export class AiModule {}

/** Answers, drafts, style profiles and outfit matching, in the worker only. */
@Module({
  imports: [FileScanModule],
  providers: [
    provider,
    AssistantRunner,
    SuggestionRunner,
    StyleProfileRunner,
    OutfitRunner,
    AiProcessor,
  ],
  exports: [AssistantRunner, SuggestionRunner, StyleProfileRunner, OutfitRunner],
})
export class AiWorkerModule {}
