'use client';

import { RANGE_PRESETS, type RangePreset } from '@zewarhub/contracts';
import { CalendarRange } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Link, useRouter } from '@/i18n/navigation';
import { cn } from '@/lib/cn';

/**
 * Presets are plain links, so the range lives in the address and can be shared or bookmarked.
 * A custom range is two dates; the store's own calendar decides where days start and end.
 */
export function RangePicker({
  base,
  active,
  from,
  to,
  today,
}: {
  base: string;
  active: RangePreset | null;
  from: string;
  to: string;
  today: string;
}) {
  const t = useTranslations('analytics');
  const router = useRouter();
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const backwards = start > end;

  function apply(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (backwards || !start || !end) return;
    router.push(`${base}?from=${start}&to=${end}`);
  }

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
      <nav aria-label={t('rangeLabel')}>
        <ul className="border-rule flex flex-wrap gap-1 rounded-full border p-1">
          {RANGE_PRESETS.map((preset) => (
            <li key={preset}>
              <Link
                href={`${base}?preset=${preset}`}
                aria-current={active === preset ? 'true' : undefined}
                className={cn(
                  'hl flex min-h-9 items-center rounded-full px-4',
                  active === preset && 'bg-sunken font-semibold',
                )}
              >
                {t(`preset_${preset}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <form onSubmit={apply} className="flex flex-wrap items-start gap-2" noValidate>
        <TextField
          type="date"
          label={t('from')}
          value={start}
          max={today}
          dir="ltr"
          onChange={(e) => {
            setStart(e.target.value);
          }}
        />
        <TextField
          type="date"
          label={t('to')}
          value={end}
          max={today}
          dir="ltr"
          error={backwards ? t('rangeBackwards') : undefined}
          onChange={(e) => {
            setEnd(e.target.value);
          }}
        />
        <Button type="submit" variant="secondary" disabled={backwards} className="mt-8">
          <CalendarRange aria-hidden className="size-4" />
          {t('apply')}
        </Button>
      </form>
    </div>
  );
}
