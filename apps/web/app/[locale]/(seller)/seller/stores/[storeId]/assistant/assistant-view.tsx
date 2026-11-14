'use client';

import {
  MAX_QUESTION_CHARS,
  type AiUsageToday,
  type AssistantThread,
  type AssistantThreadDetail,
  type ErrorCode,
} from '@zewarhub/contracts';
import { MessageSquarePlus, SendHorizontal, Sparkles } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { CheckBadge, FactView } from '@/components/ai/facts';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case } from '@/components/ui/content';
import { Alert } from '@/components/ui/feedback';
import { apiRequest } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';

const POLL_MS = 1500;

const waiting = (thread: AssistantThreadDetail | null) =>
  thread?.messages.some((m) => m.status === 'PENDING') ?? false;

export function AssistantView({
  storeId,
  initialThreads,
  initialThread,
  initialUsage,
}: {
  storeId: string;
  initialThreads: AssistantThread[];
  initialThread: AssistantThreadDetail | null;
  initialUsage: AiUsageToday;
}) {
  const t = useTranslations('ai');
  const locale = useLocale();
  const [threads, setThreads] = useState(initialThreads);
  const [thread, setThread] = useState(initialThread);
  const [usage, setUsage] = useState(initialUsage);
  const [question, setQuestion] = useState('');
  const send = useApiAction();
  const open = useApiAction();
  const end = useRef<HTMLDivElement>(null);
  const base = `/v1/stores/${storeId}/ai`;

  // While an answer is being written, look again every moment, then stop.
  useEffect(() => {
    if (!thread || !waiting(thread)) return;
    const timer = setTimeout(() => {
      apiRequest<AssistantThreadDetail>(`${base}/threads/${thread.id}`)
        .then(setThread)
        .catch(() => {
          // Tried again on the next tick.
        });
    }, POLL_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [thread, base]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [thread?.messages.length, thread]);

  async function ask(text: string) {
    const trimmed = text.trim();
    if (trimmed.length < 2) return;
    const path =
      thread && thread.kind === 'CHAT'
        ? `${base}/threads/${thread.id}/messages`
        : `${base}/threads`;
    const result = await send.run(() =>
      apiRequest<AssistantThreadDetail>(path, { body: { question: trimmed, locale } }),
    );
    if (!result) return;
    setQuestion('');
    setThread(result);
    setUsage((u) => ({ ...u, used: u.used + 1 }));
    setThreads((list) => [result, ...list.filter((x) => x.id !== result.id)]);
  }

  async function select(id: string) {
    const result = await open.run(() => apiRequest<AssistantThreadDetail>(`${base}/threads/${id}`));
    if (result) setThread(result);
  }

  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    void ask(question);
  }

  const problem = (code: ErrorCode | null) => {
    if (code === 'AI_LIMIT_REACHED') return t('limitReached');
    if (code === 'AI_UNAVAILABLE') return t('unavailable');
    if (code === 'CONFLICT') return t('stillAnswering');
    return code ? t('failed') : null;
  };
  const error = problem(send.error) ?? problem(open.error);
  const busy = waiting(thread) || send.pending;
  const left = Math.max(0, usage.limit - usage.used);

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="flex flex-col gap-3">
        <Button
          variant="secondary"
          onClick={() => {
            setThread(null);
          }}
        >
          <MessageSquarePlus aria-hidden className="size-4" />
          {t('newChat')}
        </Button>
        <nav aria-label={t('history')}>
          {threads.length === 0 ? (
            <p className="t-small text-muted">{t('noHistory')}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {threads.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => void select(item.id)}
                    aria-current={thread?.id === item.id ? 'true' : undefined}
                    className={cn(
                      'hl w-full truncate rounded-lg px-3 py-2 text-start',
                      thread?.id === item.id ? 'bg-sunken font-semibold' : 'text-muted',
                    )}
                  >
                    {item.kind === 'SUMMARY' ? `${t('summaryPrefix')} ` : ''}
                    {item.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
        <p className="t-small text-muted">
          {t('usage', {
            used: formatNumber(usage.used, locale),
            limit: formatNumber(usage.limit, locale),
          })}
        </p>
      </aside>

      <section className="flex min-w-0 flex-col gap-4" aria-label={t('conversation')}>
        <Case gem="jade" className="flex min-h-[24rem] flex-col gap-4">
          {!thread ? (
            <div className="flex flex-col gap-3">
              <p className="text-muted">{t('intro')}</p>
              <ul className="flex flex-wrap gap-2">
                {(['example1', 'example2', 'example3', 'example4'] as const).map((key) => (
                  <li key={key}>
                    <button
                      type="button"
                      disabled={busy || left === 0}
                      onClick={() => void ask(t(key))}
                      className="hl border-rule rounded-full border px-3 py-1.5 text-start"
                    >
                      <Sparkles aria-hidden className="text-gold-text me-1 inline size-4" />
                      {t(key)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ol className="flex flex-col gap-4" aria-live="polite">
              {thread.messages.map((message) => (
                <li
                  key={message.id}
                  className={cn('flex', message.role === 'USER' ? 'justify-end' : 'justify-start')}
                >
                  {message.role === 'USER' ? (
                    <p className="bg-sunken max-w-[85%] rounded-2xl px-4 py-2 whitespace-pre-wrap">
                      {message.text}
                    </p>
                  ) : message.status === 'PENDING' ? (
                    <p className="text-muted animate-pulse">{t('thinking')}</p>
                  ) : message.status === 'FAILED' ? (
                    <p className="text-danger">{t('answerFailed')}</p>
                  ) : (
                    <div className="flex w-full max-w-full flex-col gap-3">
                      <p className="whitespace-pre-wrap">{message.text}</p>
                      <div>
                        <CheckBadge message={message} />
                      </div>
                      {message.facts.length > 0 ? (
                        <div className="flex flex-col gap-3">
                          {message.facts.map((fact, i) => (
                            <FactView key={i} fact={fact} />
                          ))}
                        </div>
                      ) : null}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
          <div ref={end} />
        </Case>

        {error ? <Alert tone="danger" title={error} /> : null}
        {thread?.kind === 'SUMMARY' ? (
          <p className="t-small text-muted">{t('summaryReadOnly')}</p>
        ) : (
          <form onSubmit={submit} className="flex items-end gap-2">
            <label className="flex flex-1 flex-col gap-1">
              <span className="sr-only">{t('askLabel')}</span>
              <textarea
                value={question}
                maxLength={MAX_QUESTION_CHARS}
                rows={2}
                placeholder={t('placeholder')}
                onChange={(e) => {
                  setQuestion(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void ask(question);
                  }
                }}
                className="field border-rule bg-surface min-h-12 w-full resize-y rounded-xl border px-3 py-2"
              />
            </label>
            <Button
              type="submit"
              loading={send.pending}
              disabled={busy || left === 0 || question.trim().length < 2}
            >
              <SendHorizontal aria-hidden className="mirror-rtl size-4" />
              {t('send')}
            </Button>
          </form>
        )}
        <p className="t-small text-muted">{t('disclaimer')}</p>
      </section>
    </div>
  );
}
