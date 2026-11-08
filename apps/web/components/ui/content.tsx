import { Check, ChevronRight, Diamond, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/cn';

/** Keeps figures, SKUs and IBANs left to right and readable inside right-to-left text. */
export function Figure({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <bdi dir="ltr" className={cn('figure', className)}>
      {children}
    </bdi>
  );
}

export type Gem = 'gold' | 'ruby' | 'emerald' | 'sapphire' | 'amethyst';

export function Case({
  sheen = false,
  gem,
  className,
  children,
}: {
  sheen?: boolean;
  gem?: Gem | undefined;
  className?: string;
  children: ReactNode;
}) {
  // Default padding only when the caller sets none, because two padding classes would conflict.
  const padded = /(^|\s)p-\d/.test(className ?? '');
  return (
    <div
      className={cn(
        'case',
        gem && `gem-${gem}`,
        sheen && 'case-sheen',
        !padded && 'p-6',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Ornament({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('rule-ornament', className)}>
      <Diamond className="size-3" />
    </div>
  );
}

export function GemChip({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span aria-hidden className={cn('gem-chip', className)}>
      <Icon className="size-5" />
    </span>
  );
}

export function StatTile({
  label,
  value,
  note,
  tag,
  icon,
  gem = 'gold',
}: {
  label: string;
  value: ReactNode;
  note?: string | undefined;
  tag?: ReactNode;
  icon?: LucideIcon | undefined;
  gem?: Gem;
}) {
  return (
    <Case sheen gem={gem} className="flex flex-col gap-1">
      <div className="flex items-start justify-between gap-3">
        <p className="t-small text-muted">{label}</p>
        {icon ? <GemChip icon={icon} /> : null}
      </div>
      <p className="font-latin text-2xl font-semibold tabular-nums sm:text-3xl">{value}</p>
      {note ? <p className="t-small text-muted">{note}</p> : null}
      {tag ? <div className="mt-auto pt-2">{tag}</div> : null}
    </Case>
  );
}

export function DataTable({
  caption,
  scrollLabel,
  children,
}: {
  caption: string;
  scrollLabel: string;
  children: ReactNode;
}) {
  return (
    // Keyboard users must be able to scroll a table that overflows on small screens.
    <div
      role="region"
      aria-label={scrollLabel}
      tabIndex={0}
      className="border-rule bg-surface overflow-x-auto rounded-lg border"
    >
      <table className="font-dense t-small w-full min-w-[34rem] border-collapse">
        <caption className="text-muted border-rule border-b px-4 py-2 text-start">
          {caption}
        </caption>
        {children}
      </table>
    </div>
  );
}

export function Th({ numeric = false, children }: { numeric?: boolean; children: ReactNode }) {
  return (
    <th
      scope="col"
      className={cn(
        'border-rule bg-sunken border-b px-4 py-2 font-semibold whitespace-nowrap',
        numeric ? 'text-end' : 'text-start',
      )}
    >
      {children}
    </th>
  );
}

export function Td({ numeric = false, children }: { numeric?: boolean; children: ReactNode }) {
  return (
    <td
      className={cn(
        'border-rule border-b px-4 py-2.5 whitespace-nowrap',
        numeric ? 'text-end' : 'text-start',
      )}
    >
      {children}
    </td>
  );
}

export function Breadcrumbs({
  label,
  items,
}: {
  label: string;
  items: { label: string; href?: ComponentProps<typeof Link>['href'] }[];
}) {
  return (
    <nav aria-label={label}>
      <ol className="t-small flex flex-wrap items-center gap-1.5">
        {items.map((item, index) => (
          <li key={item.label} className="flex items-center gap-1.5">
            {index > 0 ? (
              <ChevronRight aria-hidden className="text-muted mirror-rtl size-3.5" />
            ) : null}
            {item.href ? (
              <Link href={item.href} className="hl link px-1.5 py-0.5">
                {item.label}
              </Link>
            ) : (
              <span aria-current="page" className="text-muted">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export type StepState = 'done' | 'current' | 'upcoming';

export function Stepper({
  label,
  steps,
  stateLabels,
}: {
  label: string;
  steps: { label: string; state: StepState }[];
  stateLabels: Record<StepState, string>;
}) {
  return (
    <ol aria-label={label} className="flex flex-col gap-3 sm:flex-row sm:gap-0">
      {steps.map((step, index) => (
        <li
          key={step.label}
          aria-current={step.state === 'current' ? 'step' : undefined}
          className="flex flex-1 items-center gap-3"
        >
          <span
            className={cn(
              'flex size-8 shrink-0 items-center justify-center rounded-full border',
              step.state === 'done' && 'border-accent bg-accent text-on-accent',
              step.state === 'current' && 'border-accent text-accent border-2',
              step.state === 'upcoming' && 'border-rule-strong text-muted',
            )}
          >
            {step.state === 'done' ? (
              <Check aria-hidden className="size-4" />
            ) : (
              <Figure className="t-small">{index + 1}</Figure>
            )}
          </span>
          <span className="flex flex-col">
            <span className="font-medium">{step.label}</span>
            <span className="t-small text-muted">{stateLabels[step.state]}</span>
          </span>
          {index < steps.length - 1 ? (
            <span aria-hidden className="bg-rule mx-3 hidden h-px flex-1 sm:block" />
          ) : null}
        </li>
      ))}
    </ol>
  );
}
