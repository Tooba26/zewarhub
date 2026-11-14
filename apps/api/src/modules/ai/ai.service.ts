import { Injectable } from '@nestjs/common';
import {
  analyticsRangeSchema,
  type AiUsageToday,
  type AskInput,
  type AssistantMessage,
  type AssistantThread,
  type AssistantThreadDetail,
  type ContentSuggestion,
  type Fact,
  type SuggestionField,
  type SuggestionOutput,
  type SuggestionRequest,
  type SummaryRequest,
} from '@zewarhub/contracts';
import type {
  AiGeneration,
  AssistantMessage as MessageRow,
  AssistantThread as ThreadRow,
} from '../../generated/prisma/client.js';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';

/** Threads listed in the sidebar. */
const THREAD_LIST = 30;
/** Messages shown in one thread, newest kept. */
const THREAD_MESSAGES = 60;

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

const threadView = (t: ThreadRow): AssistantThread => ({
  id: t.id,
  kind: t.kind,
  title: t.title,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
});

const messageView = (m: MessageRow): AssistantMessage => ({
  id: m.id,
  role: m.role,
  status: m.status,
  text: m.text,
  facts: Array.isArray(m.facts) ? (m.facts as unknown as Fact[]) : [],
  verified: m.verified,
  createdAt: m.createdAt.toISOString(),
});

const suggestionView = (g: AiGeneration): ContentSuggestion => ({
  id: g.id,
  productId: g.productId,
  fields: g.fields as SuggestionField[],
  status: g.status,
  suggestion: (g.suggestion as Partial<SuggestionOutput> | null) ?? null,
  createdAt: g.createdAt.toISOString(),
});

/** A thread's name: the start of its first question, on one line. */
const titleFrom = (question: string) => {
  const line = question.replace(/\s+/g, ' ').trim();
  return line.length <= 80 ? line : `${line.slice(0, 79).trimEnd()}…`;
};

/**
 * The API side of AI features. It records requests and queues them; the worker calls the model.
 * Threads belong to the person who started them, inside their store.
 */
@Injectable()
export class AiService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly outbox: OutboxService,
    @InjectEnv() private readonly env: Env,
  ) {}

  private get enabled(): boolean {
    return this.env.AI_PROVIDER !== 'none';
  }

  /** Questions, summaries and drafts asked for since midnight in the store's own time. */
  private async usedToday(tx: TenantTx, storeId: string): Promise<number> {
    const [row] = await tx.$queryRaw<{ used: bigint }[]>`
      WITH start AS (
        SELECT date_trunc('day', now() AT TIME ZONE timezone) AT TIME ZONE timezone AS at
          FROM stores WHERE id = ${storeId}::uuid
      )
      SELECT (SELECT COUNT(*) FROM assistant_messages m, start
                WHERE m.store_id = ${storeId}::uuid AND m.role = 'USER' AND m.created_at >= start.at)
           + (SELECT COUNT(*) FROM ai_generations g, start
                WHERE g.store_id = ${storeId}::uuid AND g.created_at >= start.at) AS used`;
    return Number(row?.used ?? 0);
  }

  /**
   * Refuses when AI is off or the store has used its requests for today. The advisory lock makes
   * the count and the insert that follows one step, so two requests cannot both take the last one.
   */
  private async admit(tx: TenantTx, storeId: string): Promise<void> {
    if (!this.enabled) {
      throw new AppException('AI_UNAVAILABLE', 503, 'AI features are switched off');
    }
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ai-limit:' || ${storeId}))`;
    if ((await this.usedToday(tx, storeId)) >= this.env.AI_DAILY_REQUESTS) {
      throw new AppException(
        'AI_LIMIT_REACHED',
        429,
        'Daily AI limit reached',
        `This store can make ${String(this.env.AI_DAILY_REQUESTS)} AI requests a day.`,
      );
    }
  }

  async usage(principal: Principal, access: StoreAccess): Promise<AiUsageToday> {
    const used = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) => this.usedToday(tx, access.storeId),
    );
    return { enabled: this.enabled, used, limit: this.env.AI_DAILY_REQUESTS };
  }

  async threads(principal: Principal, access: StoreAccess): Promise<AssistantThread[]> {
    const rows = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) =>
        tx.assistantThread.findMany({
          where: { storeId: access.storeId, createdBy: principal.userId },
          orderBy: { updatedAt: 'desc' },
          take: THREAD_LIST,
        }),
    );
    return rows.map(threadView);
  }

  private async detail(tx: TenantTx, thread: ThreadRow): Promise<AssistantThreadDetail> {
    const messages = await tx.assistantMessage.findMany({
      where: { threadId: thread.id, storeId: thread.storeId },
      orderBy: { createdAt: 'desc' },
      take: THREAD_MESSAGES,
    });
    return { ...threadView(thread), messages: messages.reverse().map(messageView) };
  }

  async thread(
    principal: Principal,
    access: StoreAccess,
    id: string,
  ): Promise<AssistantThreadDetail> {
    return this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, async (tx) => {
      const thread = await tx.assistantThread.findFirst({
        where: { id, storeId: access.storeId, createdBy: principal.userId },
      });
      if (!thread) throw notFound();
      return this.detail(tx, thread);
    });
  }

  /** Adds a question and an answer waiting to be written, then queues the answer. */
  private async enqueueQuestion(
    tx: TenantTx,
    thread: ThreadRow,
    question: string,
    locale: 'en' | 'ur',
  ): Promise<void> {
    // Both times come from one clock, the answer a millisecond later, so it always sorts after.
    const at = Date.now();
    await tx.assistantMessage.create({
      data: {
        threadId: thread.id,
        storeId: thread.storeId,
        role: 'USER',
        text: question,
        createdAt: new Date(at),
      },
    });
    const answer = await tx.assistantMessage.create({
      data: {
        threadId: thread.id,
        storeId: thread.storeId,
        role: 'ASSISTANT',
        status: 'PENDING',
        createdAt: new Date(at + 1),
      },
    });
    await tx.assistantThread.update({ where: { id: thread.id }, data: { updatedAt: new Date() } });
    await this.outbox.enqueue(tx, 'ai.reply', {
      messageId: answer.id,
      storeId: thread.storeId,
      locale,
    });
  }

  async ask(
    principal: Principal,
    access: StoreAccess,
    threadId: string | null,
    input: AskInput,
  ): Promise<AssistantThreadDetail> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      let thread: ThreadRow | null;
      if (threadId) {
        thread = await tx.assistantThread.findFirst({
          where: { id: threadId, storeId, createdBy: principal.userId, kind: 'CHAT' },
        });
        if (!thread) throw notFound();
        const waiting = await tx.assistantMessage.count({
          where: { threadId, storeId, status: 'PENDING' },
        });
        if (waiting > 0) {
          throw new AppException('CONFLICT', 409, 'Still answering the last question');
        }
      } else {
        thread = null;
      }
      await this.admit(tx, storeId);
      thread ??= await tx.assistantThread.create({
        data: { storeId, createdBy: principal.userId, title: titleFrom(input.question) },
      });
      await this.enqueueQuestion(tx, thread, input.question, input.locale);
      return this.detail(tx, thread);
    });
  }

  /** A written summary of a period, answered and checked like any question. */
  async summarise(
    principal: Principal,
    access: StoreAccess,
    input: SummaryRequest,
  ): Promise<AssistantThreadDetail> {
    const range = analyticsRangeSchema.safeParse(input);
    if (!range.success) {
      throw new AppException('VALIDATION_FAILED', 400, 'Validation failed', undefined, [
        { path: 'from', message: range.error.issues[0]?.message ?? 'Invalid range' },
      ]);
    }
    const { storeId } = access;
    const question =
      input.locale === 'ur'
        ? `${input.from} سے ${input.to} تک اسٹور کی کارکردگی کا خلاصہ پچھلی مدت کے مقابلے میں بتائیں: آمدنی، آرڈرز، سب سے زیادہ بکنے والی پروڈکٹس اور کوئی نمایاں بات۔`
        : `Summarise how the store did from ${input.from} to ${input.to} compared with the previous period: revenue, orders, best sellers and anything that stands out.`;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      await this.admit(tx, storeId);
      const thread = await tx.assistantThread.create({
        data: {
          storeId,
          createdBy: principal.userId,
          kind: 'SUMMARY',
          title:
            input.locale === 'ur'
              ? `خلاصہ ${input.from} – ${input.to}`
              : `Summary ${input.from} – ${input.to}`,
        },
      });
      await this.enqueueQuestion(tx, thread, question, input.locale);
      return this.detail(tx, thread);
    });
  }

  async requestSuggestion(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    input: SuggestionRequest,
  ): Promise<ContentSuggestion> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const product = await tx.product.findFirst({ where: { id: productId, storeId } });
      if (!product) throw notFound();
      await this.admit(tx, storeId);
      const row = await tx.aiGeneration.create({
        data: {
          storeId,
          productId,
          requestedBy: principal.userId,
          fields: [...new Set(input.fields)],
          note: input.note ?? null,
        },
      });
      await this.outbox.enqueue(tx, 'ai.suggest', { generationId: row.id, storeId });
      return suggestionView(row);
    });
  }

  async latestSuggestion(
    principal: Principal,
    access: StoreAccess,
    productId: string,
  ): Promise<ContentSuggestion | null> {
    const row = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) =>
        tx.aiGeneration.findFirst({
          where: { storeId: access.storeId, productId },
          orderBy: { createdAt: 'desc' },
        }),
    );
    return row ? suggestionView(row) : null;
  }

  /** Records the seller's choice. Accepting fills the editor; the product changes when they save. */
  async decide(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    id: string,
    decision: 'ACCEPTED' | 'REJECTED',
  ): Promise<ContentSuggestion> {
    return this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, async (tx) => {
      const row = await tx.aiGeneration.findFirst({
        where: { id, productId, storeId: access.storeId },
      });
      if (!row) throw notFound();
      if (row.status !== 'READY') {
        throw new AppException('CONFLICT', 409, 'This suggestion is not waiting for a decision');
      }
      const updated = await tx.aiGeneration.update({
        where: { id },
        data: { status: decision, decidedAt: new Date(), decidedBy: principal.userId },
      });
      return suggestionView(updated);
    });
  }
}
