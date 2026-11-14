'use client';

import type { AssistantThreadDetail, ErrorCode, Forecast } from '@zewarhub/contracts';
import { Sparkles, TrendingUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { CheckBadge, FactView } from '@/components/ai/facts';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case, Figure, GemChip } from '@/components/ui/content';
import { Alert } from '@/components/ui/feedback';
import { Link } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';
import { formatDay, rupees } from '@/lib/analytics';
import { formatMoney } from '@/lib/format';

const POLL_MS = 1500;

/** A written summary of the range on screen. Every figure in it is checked like any answer. */
export function SummaryCard({
  storeId,
  from,
  to,
  enabled,
}: {
  storeId: string;
  from: string;
  to: string;
  enabled: boolean;
}) {
  const t = useTranslations('ai');
  const locale = useLocale();
  const [thread, setThread] = useState<AssistantThreadDetail | null>(null);
  const run = useApiAction();
  const answer = thread?.messages.at(-1);
  const pending = answer?.status === 'PENDING';

  useEffect(() => {
    if (!thread || !pending) return;
    const timer = setTimeout(() => {
      apiRequestThread(storeId, thread.id)
        .then(setThread)
        .catch(() => undefined);
    }, POLL_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [thread, pending, storeId]);

  async function summarise() {
    const result = await run.run(() =>
      apiRequestSummary(storeId, { from, to, locale: locale === 'ur' ? 'ur' : 'en' }),
    );
    if (result) setThread(result);
  }

  const problem = (code: ErrorCode | null) =>
    code === 'AI_LIMIT_REACHED' ? t('limitReached') : code ? t('failed') : null;

  return (
    <Case gem="gold" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <GemChip icon={Sparkles} />
        <div className="min-w-0 flex-1">
          <h2 className="t-heading">{t('summaryTitle')}</h2>
          <p className="t-small text-muted">{t('summaryLead')}</p>
        </div>
        {enabled ? (
          <Button
            variant="secondary"
            onClick={() => void summarise()}
            loading={run.pending || pending}
          >
            <Sparkles aria-hidden className="size-4" />
            {answer ? t('summaryAgain') : t('summaryCreate')}
          </Button>
        ) : (
          <p className="t-small text-muted">{t('offShort')}</p>
        )}
      </div>
      {problem(run.error) ? <Alert tone="danger" title={problem(run.error) ?? ''} /> : null}
      <div aria-live="polite">
        {pending ? <p className="text-muted animate-pulse">{t('thinking')}</p> : null}
        {answer && answer.status !== 'PENDING' ? (
          <div className="flex flex-col gap-3">
            <p className="whitespace-pre-wrap">
              {answer.status === 'FAILED' ? t('answerFailed') : answer.text}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <CheckBadge message={answer} />
              <Link href={`/seller/stores/${storeId}/assistant`} className="hl link t-small">
                {t('askMore')}
              </Link>
            </div>
            {answer.verified === false
              ? answer.facts.map((fact, i) => <FactView key={i} fact={fact} />)
              : null}
          </div>
        ) : null}
      </div>
    </Case>
  );
}

const apiRequestThread = (storeId: string, id: string) =>
  apiRequest<AssistantThreadDetail>(`/v1/stores/${storeId}/ai/threads/${id}`);
const apiRequestSummary = (storeId: string, body: object) =>
  apiRequest<AssistantThreadDetail>(`/v1/stores/${storeId}/ai/summaries`, { body });

/** The next two weeks, from a method in code. It is labelled so nobody reads it as a promise. */
export function ForecastCard({ forecast }: { forecast: Forecast }) {
  const t = useTranslations('ai');
  const locale = useLocale();
  const max = Math.max(1, ...forecast.points.map((p) => p.value));
  const first = forecast.points[0];
  const last = forecast.points.at(-1);
  return (
    <Case gem="emerald" className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <GemChip icon={TrendingUp} />
        <div>
          <h2 className="t-heading">{t('forecastTitle', { days: forecast.points.length })}</h2>
          <p className="t-small text-muted">{t('forecastMethod')}</p>
        </div>
      </div>
      {forecast.dataSource === null ? (
        <p className="text-muted">{t('forecastEmpty')}</p>
      ) : (
        <>
          <p className="text-2xl font-semibold">
            <Figure>{formatMoney(rupees(forecast.total), locale)}</Figure>
          </p>
          <div dir="ltr" aria-hidden className="flex h-16 items-end gap-0.5">
            {forecast.points.map((p) => (
              <span
                key={p.day}
                className="bar-grow bg-chart flex-1 rounded-t opacity-70"
                style={{ height: `${String(Math.max(2, (p.value / max) * 100))}%` }}
              />
            ))}
          </div>
          {first && last ? (
            <p className="t-small text-muted">
              {formatDay(first.day, locale)} – {formatDay(last.day, locale)} ·{' '}
              {t('forecastBasedOn', {
                from: formatDay(forecast.basedOn.from, locale),
                to: formatDay(forecast.basedOn.to, locale),
              })}
              {forecast.dataSource === 'SEED' ? ` · ${t('demoData')}` : ''}
            </p>
          ) : null}
        </>
      )}
    </Case>
  );
}
