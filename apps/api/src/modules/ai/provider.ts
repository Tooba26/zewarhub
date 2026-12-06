/**
 * The port between ZewarHub and a language model. The assistant loop, the number check and the
 * tools never see a vendor's types, so the provider can change and the tests run on a mock.
 */

export const AI_PROVIDER = Symbol('AI_PROVIDER');

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema with `additionalProperties: false`; inputs are validated again before use. */
  inputSchema: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

export interface ToolResult {
  id: string;
  /** JSON text. Seller-entered text inside it is data, never instructions. */
  content: string;
  isError: boolean;
}

/**
 * The conversation for one answer, in a neutral form. `raw` keeps a provider's own content (such
 * as thinking blocks) so it can be sent back unchanged within the same answer.
 */
export type Turn =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; toolCalls: ToolCall[]; raw: unknown }
  | { role: 'tool'; results: ToolResult[] };

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface Reply {
  text: string;
  toolCalls: ToolCall[];
  stop: 'end' | 'tool' | 'refusal' | 'max_tokens' | 'other';
  /** The model that answered, which can differ from the one asked after a refusal fallback. */
  model: string;
  usage: Usage;
  raw: unknown;
}

/** A picture sent with a prompt. Only re-encoded photos from the media pipeline are sent. */
export interface PromptImage {
  mediaType: 'image/webp' | 'image/jpeg' | 'image/png';
  data: Uint8Array;
}

export interface AiProvider {
  readonly name: 'mock' | 'anthropic';
  readonly model: string;
  /** One model call: the next step of a conversation that may use tools. */
  converse(input: { system: string; tools: ToolSpec[]; turns: Turn[] }): Promise<Reply>;
  /** One model call whose answer must be JSON matching `schema`. */
  structured(input: {
    system: string;
    prompt: string;
    schema: Record<string, unknown>;
    /** Photos to read with the prompt, placed before it. */
    images?: PromptImage[];
  }): Promise<{ json: unknown; refused: boolean; model: string; usage: Usage }>;
}

export const NO_USAGE: Usage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};
