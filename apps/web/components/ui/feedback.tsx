import {
  Ban,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock,
  Eye,
  Info,
  MessageCircleQuestion,
  Send,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const toneClasses: Record<Tone, string> = {
  neutral: 'bg-sunken text-ink',
  info: 'bg-info-soft text-info',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
};

/** Colour never carries meaning alone: each badge also has an icon and text. */
export function Badge({
  tone = 'neutral',
  icon: Icon,
  children,
}: {
  tone?: Tone;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        't-small inline-flex items-center gap-1.5 rounded-[2px] px-2 py-0.5 font-medium',
        toneClasses[tone],
      )}
    >
      {Icon ? <Icon aria-hidden className="size-3.5 shrink-0" /> : null}
      {children}
    </span>
  );
}

export type ApplicationStatus =
  'draft' | 'submitted' | 'underReview' | 'moreInfo' | 'approved' | 'rejected' | 'suspended';

const statusStyles: Record<ApplicationStatus, { tone: Tone; icon: LucideIcon }> = {
  draft: { tone: 'neutral', icon: CircleDashed },
  submitted: { tone: 'info', icon: Send },
  underReview: { tone: 'info', icon: Eye },
  moreInfo: { tone: 'warning', icon: MessageCircleQuestion },
  approved: { tone: 'success', icon: CircleCheck },
  rejected: { tone: 'danger', icon: CircleAlert },
  suspended: { tone: 'danger', icon: Ban },
};

export function StatusBadge({
  status,
  children,
}: {
  status: ApplicationStatus;
  children: ReactNode;
}) {
  const { tone, icon } = statusStyles[status];
  return (
    <Badge tone={tone} icon={icon}>
      {children}
    </Badge>
  );
}

const alertIcons: Record<Exclude<Tone, 'neutral'>, LucideIcon> = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
};

export function Alert({
  tone,
  title,
  children,
}: {
  tone: Exclude<Tone, 'neutral'>;
  title: string;
  children?: ReactNode;
}) {
  const Icon = alertIcons[tone];
  return (
    <div className={cn('flex gap-3 rounded-[2px] p-4', toneClasses[tone])}>
      <Icon aria-hidden className="mt-1 size-5 shrink-0" />
      <div>
        <p className="font-semibold">{title}</p>
        {children ? <div className="t-small">{children}</div> : null}
      </div>
    </div>
  );
}

export function SampleTag({ children }: { children: ReactNode }) {
  return (
    <Badge tone="warning" icon={Clock}>
      {children}
    </Badge>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton rounded-[2px]', className)} />;
}

export function LoadingRows({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-3">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-11 w-full" />
      ))}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="border-rule flex flex-col items-center gap-3 rounded-[2px] border border-dashed p-8 text-center">
      <Icon aria-hidden className="text-gold-text size-8" />
      <p className="t-heading">{title}</p>
      <p className="text-muted max-w-sm">{body}</p>
      {action}
    </div>
  );
}

export function ErrorState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="bg-danger-soft text-danger flex flex-col items-center gap-3 rounded-[2px] p-8 text-center"
    >
      <CircleAlert aria-hidden className="size-8" />
      <p className="t-heading">{title}</p>
      <p className="max-w-sm">{body}</p>
      {action}
    </div>
  );
}
