import type { StoreStatus } from '@zewarhub/contracts';
import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { STATUS_GEM, STATUS_KEYS } from '@/lib/store-status';

export interface TimelineEvent {
  id: string;
  to: StoreStatus;
  reason: string | null;
  at: string;
  by: string;
}

/** Newest first, each step in its status colour, with the reason when one was given. */
export function StatusTimeline({ events }: { events: TimelineEvent[] }) {
  const t = useTranslations('seller');
  const locale = useLocale();
  return (
    <ol className="border-rule relative flex flex-col gap-4 border-s-2 ps-6">
      {[...events].reverse().map((event, index) => (
        <li key={event.id} className="relative">
          <span
            aria-hidden
            className={cn(
              `gem-${STATUS_GEM[event.to]} timeline-dot absolute -start-[1.95rem] top-1.5 size-3.5 rounded-full`,
              index === 0 && 'timeline-dot-live',
            )}
          />
          <p className="font-medium">{t(`status.${STATUS_KEYS[event.to]}`)}</p>
          <p className="t-small text-muted">
            {event.by} · <time dateTime={event.at}>{formatDate(new Date(event.at), locale)}</time>
          </p>
          {event.reason ? (
            <p className="bg-sunken t-small mt-1 rounded-lg px-3 py-2 whitespace-pre-line">
              {event.reason}
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
