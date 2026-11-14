import { z } from 'zod';
import type { AnalyticsKpis, DataSource, DemandFigure, ProductFigure } from './analytics.js';

// ---- Assistant (plan section 8) -------------------------------------------------------------------

export const THREAD_KINDS = ['CHAT', 'SUMMARY'] as const;
export type ThreadKind = (typeof THREAD_KINDS)[number];

export const MESSAGE_STATUSES = ['PENDING', 'DONE', 'FAILED', 'REFUSED'] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

/** Longest question a seller can ask. */
export const MAX_QUESTION_CHARS = 1000;

export const askSchema = z.object({
  question: z.string().trim().min(2).max(MAX_QUESTION_CHARS),
  /** The language to answer in. */
  locale: z.enum(['en', 'ur']).default('en'),
});
export type AskInput = z.infer<typeof askSchema>;

export const summaryRequestSchema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  locale: z.enum(['en', 'ur']).default('en'),
});
export type SummaryRequest = z.infer<typeof summaryRequestSchema>;

/**
 * A figure the assistant looked up, shown as structured data beside its words rather than as
 * generated text. Each kind matches one read-only tool.
 */
export type Fact =
  | {
      kind: 'summary';
      from: string;
      to: string;
      dataSource: DataSource | null;
      currency: string;
      kpis: AnalyticsKpis;
      previousKpis: AnalyticsKpis;
    }
  | {
      kind: 'trend';
      from: string;
      to: string;
      dataSource: DataSource | null;
      points: { start: string; revenueMinor: number; orders: number }[];
    }
  | {
      kind: 'bestSellers';
      from: string;
      to: string;
      dataSource: DataSource | null;
      by: 'units' | 'sales';
      rows: ProductFigure[];
    }
  | {
      kind: 'demand';
      from: string;
      to: string;
      dataSource: DataSource | null;
      rows: DemandFigure[];
    }
  | {
      kind: 'lowStock';
      rows: {
        productId: string;
        title: string;
        variant: string | null;
        onHand: number;
        lowThreshold: number;
      }[];
    }
  | { kind: 'forecast'; forecast: Forecast }
  | {
      kind: 'products';
      rows: {
        productId: string;
        title: string;
        status: string;
        priceMinor: number | null;
        onHand: number;
      }[];
    };

export interface AssistantMessage {
  id: string;
  role: 'USER' | 'ASSISTANT';
  status: MessageStatus;
  text: string | null;
  facts: Fact[];
  /**
   * True when every number in `text` matched a looked-up figure. False when the words could not be
   * checked, in which case `text` is a plain notice and the facts carry the answer.
   */
  verified: boolean | null;
  createdAt: string;
}

export interface AssistantThread {
  id: string;
  kind: ThreadKind;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantThreadDetail extends AssistantThread {
  messages: AssistantMessage[];
}

export interface AiUsageToday {
  enabled: boolean;
  used: number;
  limit: number;
}

// ---- Content suggestions --------------------------------------------------------------------------

export const SUGGESTION_FIELDS = [
  'titleEn',
  'titleUr',
  'descriptionEn',
  'descriptionUr',
  'tags',
] as const;
export type SuggestionField = (typeof SUGGESTION_FIELDS)[number];

export const suggestionRequestSchema = z.object({
  fields: z.array(z.enum(SUGGESTION_FIELDS)).min(1).max(SUGGESTION_FIELDS.length),
  /** Anything the seller wants to stress, such as "for weddings". Treated as a wish, not a rule. */
  note: z.string().trim().max(300).optional(),
});
export type SuggestionRequest = z.infer<typeof suggestionRequestSchema>;

export const GENERATION_STATUSES = ['PENDING', 'READY', 'ACCEPTED', 'REJECTED', 'FAILED'] as const;
export type GenerationStatus = (typeof GENERATION_STATUSES)[number];

/** What the model must return; every field optional, because only the requested ones are filled. */
export const suggestionOutputSchema = z.object({
  titleEn: z.string().max(140).nullable(),
  titleUr: z.string().max(140).nullable(),
  descriptionEn: z.string().max(4000).nullable(),
  descriptionUr: z.string().max(4000).nullable(),
  tags: z.array(z.string().max(40)).max(12).nullable(),
});
export type SuggestionOutput = z.infer<typeof suggestionOutputSchema>;

export interface ContentSuggestion {
  id: string;
  productId: string;
  fields: SuggestionField[];
  status: GenerationStatus;
  suggestion: Partial<SuggestionOutput> | null;
  createdAt: string;
}

export const suggestionDecisionSchema = z.object({
  decision: z.enum(['ACCEPTED', 'REJECTED']),
});

// ---- Forecast -------------------------------------------------------------------------------------

export const FORECAST_DAYS = [7, 14, 30] as const;
export type ForecastDays = (typeof FORECAST_DAYS)[number];

export interface Forecast {
  metric: 'revenue' | 'orders';
  /** Always shown with the result, so nobody mistakes it for a prediction from AI. */
  method: 'weekday-average-4w';
  basedOn: { from: string; to: string };
  dataSource: DataSource | null;
  points: { day: string; value: number }[];
  total: number;
}
