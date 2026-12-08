import Anthropic from '@anthropic-ai/sdk';
import type { AiProvider, PromptImage, Reply, ToolSpec, Turn, Usage } from './provider.js';

type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;

/** A request the model will never accept as sent, such as a bad key; retrying cannot help. */
export class PermanentAiError extends Error {}

/** Claude declines some requests; on a decline the API reruns it on a suitable model by itself. */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const MAX_TOKENS = 16_000;

function usageOf(message: BetaMessage): Usage {
  return {
    inputTokens: message.usage.input_tokens,
    outputTokens: message.usage.output_tokens,
    cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
  };
}

function stopOf(reason: string | null): Reply['stop'] {
  if (reason === 'end_turn') return 'end';
  if (reason === 'tool_use') return 'tool';
  if (reason === 'refusal') return 'refusal';
  if (reason === 'max_tokens') return 'max_tokens';
  return 'other';
}

/** Turns in the neutral form, as Messages API messages. */
export function toMessages(turns: Turn[]): BetaMessageParam[] {
  return turns.map((turn): BetaMessageParam => {
    if (turn.role === 'user') return { role: 'user', content: turn.text };
    if (turn.role === 'assistant') {
      // The model's own content goes back unchanged, thinking blocks included.
      return {
        role: 'assistant',
        content: turn.raw as Anthropic.Beta.Messages.BetaContentBlockParam[],
      };
    }
    return {
      role: 'user',
      content: turn.results.map((r) => ({
        type: 'tool_result' as const,
        tool_use_id: r.id,
        content: r.content,
        is_error: r.isError,
      })),
    };
  });
}

/**
 * Claude through the official SDK. Thinking is adaptive (always on for the default model) and its
 * depth is set by `effort`. The system prompt and tool list never change between calls, so they are
 * cached; per-request details such as today's date go in the first user message instead.
 */
export class AnthropicProvider implements AiProvider {
  readonly name = 'anthropic' as const;
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string,
    private readonly effort: Effort,
  ) {
    this.client = new Anthropic({ apiKey, maxRetries: 2, timeout: 120_000 });
  }

  private async send(
    params: Omit<Anthropic.Beta.Messages.MessageCreateParamsNonStreaming, 'model' | 'max_tokens'>,
  ): Promise<BetaMessage> {
    try {
      return await this.client.beta.messages.create({
        model: this.model,
        max_tokens: MAX_TOKENS,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        ...params,
      });
    } catch (error) {
      if (
        error instanceof Anthropic.BadRequestError ||
        error instanceof Anthropic.AuthenticationError ||
        error instanceof Anthropic.PermissionDeniedError ||
        error instanceof Anthropic.NotFoundError
      ) {
        throw new PermanentAiError(`${String(error.status)} from the AI provider`);
      }
      // Rate limits, overload and network errors are retried by the queue.
      throw error;
    }
  }

  async converse(input: { system: string; tools: ToolSpec[]; turns: Turn[] }): Promise<Reply> {
    const message = await this.send({
      system: [{ type: 'text', text: input.system, cache_control: { type: 'ephemeral' } }],
      tools: input.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.inputSchema as Anthropic.Beta.Messages.BetaTool.InputSchema,
        strict: true,
      })),
      output_config: { effort: this.effort },
      messages: toMessages(input.turns),
    });
    const text = message.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('\n')
      .trim();
    const toolCalls = message.content.flatMap((block) =>
      block.type === 'tool_use' ? [{ id: block.id, name: block.name, input: block.input }] : [],
    );
    return {
      text,
      toolCalls,
      stop: stopOf(message.stop_reason),
      model: message.model,
      usage: usageOf(message),
      raw: message.content,
    };
  }

  async structured(input: {
    system: string;
    prompt: string;
    schema: Record<string, unknown>;
    images?: PromptImage[];
  }) {
    const images = (input.images ?? []).map((image) => ({
      type: 'image' as const,
      source: {
        type: 'base64' as const,
        media_type: image.mediaType,
        data: Buffer.from(image.data).toString('base64'),
      },
    }));
    const message = await this.send({
      system: [{ type: 'text', text: input.system, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: this.effort, format: { type: 'json_schema', schema: input.schema } },
      messages: [
        {
          role: 'user',
          content:
            images.length > 0 ? [...images, { type: 'text', text: input.prompt }] : input.prompt,
        },
      ],
    });
    const refused = message.stop_reason === 'refusal';
    const text = message.content.find((block) => block.type === 'text');
    let json: unknown = null;
    if (!refused && text?.type === 'text') {
      try {
        json = JSON.parse(text.text);
      } catch {
        json = null;
      }
    }
    return { json, refused, model: message.model, usage: usageOf(message) };
  }
}
