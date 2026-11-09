'use client';

import {
  APPLICATION_FIELD_KEYS,
  DOCUMENT_KINDS,
  type ErrorCode,
  type ReviewNote,
  type StoreReport,
  type StoreStatus,
} from '@zewarhub/contracts';
import {
  Ban,
  CircleCheck,
  CircleX,
  Download,
  Eye,
  Gavel,
  MessageCircleQuestion,
  NotebookPen,
  RotateCcw,
  ScanSearch,
  type LucideIcon,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { useItemLabel } from '@/components/applications/application-details';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button, type ButtonVariant } from '@/components/ui/button';
import { ClientForm, useHydrated } from '@/components/ui/client-form';
import { Case, GemChip, type Gem } from '@/components/ui/content';
import { Alert } from '@/components/ui/feedback';
import { SelectField, TextareaField, TextField } from '@/components/ui/field';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';

/** Everything a reviewer can ask the seller to update. */
const REQUEST_ITEMS = [
  ...APPLICATION_FIELD_KEYS,
  'cnic',
  'ntn',
  ...DOCUMENT_KINDS.map((kind) => `documents.${kind}`),
];

type ActionKey = 'claim' | 'reopen' | 'request' | 'approve' | 'reject' | 'suspend';

function actionKey(from: StoreStatus, to: StoreStatus): ActionKey {
  if (to === 'UNDER_REVIEW') return from === 'SUBMITTED' ? 'claim' : 'reopen';
  if (to === 'MORE_INFO_REQUIRED') return 'request';
  if (to === 'APPROVED') return 'approve';
  if (to === 'REJECTED') return 'reject';
  return 'suspend';
}

const ACTION_LOOK: Record<ActionKey, { icon: LucideIcon; variant: ButtonVariant; gem: Gem }> = {
  claim: { icon: ScanSearch, variant: 'primary', gem: 'sapphire' },
  reopen: { icon: RotateCcw, variant: 'secondary', gem: 'sapphire' },
  request: { icon: MessageCircleQuestion, variant: 'secondary', gem: 'gold' },
  approve: { icon: CircleCheck, variant: 'primary', gem: 'emerald' },
  reject: { icon: CircleX, variant: 'danger', gem: 'ruby' },
  suspend: { icon: Ban, variant: 'danger', gem: 'ruby' },
};

/** The status changes this member of staff may make now, each with what it needs. */
export function DecisionPanel({
  storeId,
  status,
  actions,
  reports = [],
}: {
  storeId: string;
  status: StoreStatus;
  actions: { to: StoreStatus; reason: boolean }[];
  /** Open public reports, which a suspension can cite. */
  reports?: StoreReport[];
}) {
  const t = useTranslations('admin');
  const itemLabel = useItemLabel();
  const router = useRouter();
  const hydrated = useHydrated();
  const action = useApiAction();
  const [chosen, setChosen] = useState<StoreStatus | null>(null);
  const [reason, setReason] = useState('');
  const [items, setItems] = useState<string[]>([]);
  const [reportId, setReportId] = useState('');
  const [invalid, setInvalid] = useState<'reason' | 'items' | null>(null);

  const current = actions.find((a) => a.to === chosen);

  async function send(to: StoreStatus, needsReason: boolean) {
    if (needsReason && reason.trim().length < 5) {
      setInvalid('reason');
      return;
    }
    if (to === 'MORE_INFO_REQUIRED' && items.length === 0) {
      setInvalid('items');
      return;
    }
    const done = await action.run(() =>
      apiRequest(`/v1/admin/stores/${storeId}/transitions`, {
        body: {
          to,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
          ...(to === 'MORE_INFO_REQUIRED' ? { items } : {}),
          ...(to === 'SUSPENDED' && reportId ? { reportId } : {}),
        },
      }),
    );
    if (done) {
      setChosen(null);
      setReason('');
      setItems([]);
      router.refresh();
    }
  }

  function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (current) void send(current.to, current.reason);
  }

  return (
    <Case gem="gold" className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <GemChip icon={Gavel} />
        <h2 className="t-heading">{t('decisionTitle')}</h2>
      </div>
      {actions.length === 0 ? (
        <p className="text-muted">{t('noActions')}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {actions.map(({ to, reason: needsReason }) => {
            const key = actionKey(status, to);
            const { icon: Icon, variant } = ACTION_LOOK[key];
            // Claiming needs nothing more, so it happens in one click.
            const direct = !needsReason && to !== 'MORE_INFO_REQUIRED';
            return (
              <Button
                key={to}
                variant={chosen === to ? 'primary' : variant}
                size="sm"
                disabled={!hydrated || action.pending}
                loading={direct && action.pending}
                aria-pressed={direct ? undefined : chosen === to}
                onClick={() => {
                  setInvalid(null);
                  if (direct) void send(to, false);
                  else setChosen(chosen === to ? null : to);
                }}
              >
                <Icon aria-hidden className="size-4" />
                {t(`actions.${key}`)}
              </Button>
            );
          })}
        </div>
      )}

      {current ? (
        <ClientForm
          onSubmit={onSubmit}
          className={cn(
            `gem-${ACTION_LOOK[actionKey(status, current.to)].gem} decision-form flex flex-col gap-4 rounded-xl p-4`,
          )}
        >
          <TextareaField
            label={current.to === 'MORE_INFO_REQUIRED' ? t('requestMessage') : t('reasonLabel')}
            hint={t('reasonHint')}
            name="reason"
            rows={3}
            required={current.reason}
            value={reason}
            error={invalid === 'reason' ? t('reasonRequired') : undefined}
            onChange={(event) => {
              setReason(event.target.value);
              setInvalid(null);
            }}
          />
          {current.to === 'SUSPENDED' && reports.length > 0 ? (
            <SelectField
              label={t('linkReport')}
              hint={t('linkReportHint')}
              name="reportId"
              value={reportId}
              onChange={(event) => {
                setReportId(event.target.value);
              }}
            >
              <option value="">{t('noReport')}</option>
              {reports.map((report) => (
                <option key={report.id} value={report.id}>
                  {t('reportOption', {
                    category: t(`reportCategories.${report.category}`),
                    date: report.createdAt.slice(0, 10),
                  })}
                </option>
              ))}
            </SelectField>
          ) : null}
          {current.to === 'MORE_INFO_REQUIRED' ? (
            <fieldset aria-describedby={invalid === 'items' ? 'items-error' : undefined}>
              <legend className="mb-2 font-medium">{t('requestItems')}</legend>
              <div className="flex flex-wrap gap-2">
                {REQUEST_ITEMS.map((item) => {
                  const on = items.includes(item);
                  return (
                    <label
                      key={item}
                      className={cn(
                        'hl t-small border-rule inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3 has-focus-visible:outline-2',
                        on && 'border-gold bg-gold/10 font-semibold',
                      )}
                    >
                      <input
                        type="checkbox"
                        className="accent-accent"
                        checked={on}
                        onChange={() => {
                          setItems(on ? items.filter((i) => i !== item) : [...items, item]);
                          setInvalid(null);
                        }}
                      />
                      {itemLabel(item)}
                    </label>
                  );
                })}
              </div>
              {invalid === 'items' ? (
                <p id="items-error" className="t-small text-danger mt-2">
                  {t('itemsRequired')}
                </p>
              ) : null}
            </fieldset>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant={ACTION_LOOK[actionKey(status, current.to)].variant}
              loading={action.pending}
            >
              {t(`confirm.${actionKey(status, current.to)}`)}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setChosen(null);
              }}
            >
              {t('cancel')}
            </Button>
          </div>
        </ClientForm>
      ) : null}
      <FormError code={action.error} />
    </Case>
  );
}

export function NotesPanel({ storeId, notes }: { storeId: string; notes: ReviewNote[] }) {
  const t = useTranslations('admin');
  const locale = useLocale();
  const router = useRouter();
  const action = useApiAction();
  const [body, setBody] = useState('');

  async function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (body.trim().length < 2) return;
    const done = await action.run(() =>
      apiRequest(`/v1/admin/stores/${storeId}/notes`, { body: { body: body.trim() } }),
    );
    if (done) {
      setBody('');
      router.refresh();
    }
  }

  return (
    <Case gem="amethyst" className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <GemChip icon={NotebookPen} />
        <div>
          <h2 className="t-heading">{t('notesTitle')}</h2>
          <p className="t-small text-muted">{t('notesLead')}</p>
        </div>
      </div>
      {notes.length === 0 ? (
        <p className="text-muted t-small">{t('notesEmpty')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {notes.map((note) => (
            <li key={note.id} className="bg-sunken rounded-xl p-3">
              <p className="whitespace-pre-line">{note.body}</p>
              <p className="t-small text-muted mt-1">
                {note.author.name} ·{' '}
                <time dateTime={note.createdAt}>
                  {formatDate(new Date(note.createdAt), locale)}
                </time>
              </p>
            </li>
          ))}
        </ul>
      )}
      <ClientForm onSubmit={onSubmit} className="flex flex-col gap-3">
        <TextareaField
          label={t('noteLabel')}
          name="note"
          rows={2}
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
          }}
        />
        <div>
          <Button type="submit" variant="secondary" size="sm" loading={action.pending}>
            {t('addNote')}
          </Button>
        </div>
      </ClientForm>
      <FormError code={action.error} />
    </Case>
  );
}

/** Staff open a document only after saying why; the reason goes in the access log. */
export function ViewDocument({
  storeId,
  fileId,
  fileName,
  available,
}: {
  storeId: string;
  fileId: string;
  fileName: string;
  available: boolean;
}) {
  const t = useTranslations('admin');
  const action = useApiAction();
  const [reason, setReason] = useState(() => t('viewReasonDefault'));

  if (!available) return null;

  async function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await action.run(() =>
      apiRequest<{ url: string }>(
        `/v1/admin/stores/${storeId}/files/${fileId}/link?reason=${encodeURIComponent(reason.trim())}`,
        { body: {} },
      ),
    );
    if (result) window.location.assign(result.url);
  }

  return (
    <details className="group">
      <summary
        className="hl t-small inline-flex min-h-9 cursor-pointer list-none items-center gap-1 rounded-full px-3 font-medium"
        aria-label={t('viewDocumentFor', { name: fileName })}
      >
        <Eye aria-hidden className="size-4" />
        {t('viewDocument')}
      </summary>
      <ClientForm onSubmit={onSubmit} className="mt-2 flex flex-col gap-2 text-start">
        <TextField
          label={t('viewReason')}
          name="reason"
          value={reason}
          minLength={5}
          onChange={(event) => {
            setReason(event.target.value);
          }}
        />
        <div>
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            loading={action.pending}
            disabled={reason.trim().length < 5}
          >
            <Download aria-hidden className="size-4" />
            {t('download')}
          </Button>
        </div>
        <ErrorLine code={action.error} />
      </ClientForm>
    </details>
  );
}

export function RevealNumber({ storeId, field }: { storeId: string; field: 'CNIC' | 'NTN' }) {
  const t = useTranslations('admin');
  const action = useApiAction();
  const [reason, setReason] = useState('');
  const [value, setValue] = useState<string | null>(null);

  if (value) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <bdi dir="ltr" className="font-semibold tracking-wide">
          {value}
        </bdi>
        <span className="t-small text-muted">{t('revealLogged')}</span>
      </span>
    );
  }

  async function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await action.run(() =>
      apiRequest<{ value: string }>(`/v1/admin/stores/${storeId}/sensitive/${field}/reveal`, {
        body: { reason: reason.trim() },
      }),
    );
    if (result) setValue(result.value);
  }

  return (
    <details className="block w-full">
      <summary className="hl t-small inline-flex min-h-9 cursor-pointer list-none items-center gap-1 rounded-full px-3 font-medium">
        <Eye aria-hidden className="size-4" />
        {t('reveal')}
      </summary>
      <ClientForm onSubmit={onSubmit} className="mt-2 flex flex-col gap-2 text-start">
        <TextField
          label={t('revealReason')}
          name="reason"
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
          }}
        />
        <div>
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            loading={action.pending}
            disabled={reason.trim().length < 5}
          >
            {t('revealAction')}
          </Button>
        </div>
        <ErrorLine code={action.error} />
      </ClientForm>
    </details>
  );
}

function ErrorLine({ code }: { code: ErrorCode | null }) {
  const t = useTranslations('admin');
  if (!code) return null;
  return (
    <div role="alert">
      <Alert tone="danger" title={t('actionFailed')} />
    </div>
  );
}
