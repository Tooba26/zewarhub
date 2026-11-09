import { useLocale } from 'next-intl';
import type { Gem } from '@/components/ui/content';
import { Figure } from '@/components/ui/content';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';

/** Status chips for a staff list, each in its gem, the current one glowing. */
export function DecideFilter({
  label,
  base,
  current,
  options,
}: {
  label: string;
  base: string;
  current: string;
  options: { value: string; label: string; gem: Gem; count: number | null }[];
}) {
  const locale = useLocale();
  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap gap-2">
        {options.map((option) => (
          <li key={option.value}>
            <Link
              href={`${base}?status=${option.value}`}
              aria-current={option.value === current ? 'page' : undefined}
              className={cn(
                `hl gem-${option.gem} queue-chip inline-flex min-h-11 items-center gap-2 rounded-full border px-4`,
                option.value === current
                  ? 'queue-chip-active font-semibold'
                  : 'border-rule text-muted',
              )}
            >
              {option.label}
              {option.count !== null ? (
                <Figure className="queue-count t-small rounded-full px-2">
                  {formatNumber(option.count, locale)}
                </Figure>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
