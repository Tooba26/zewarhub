'use client';

import type { Appeal, StoreReport } from '@zewarhub/contracts';
import { CircleCheck, CircleX, RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { ClientForm } from '@/components/ui/client-form';
import { TextareaField } from '@/components/ui/field';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

/** Runs screening again now, for example after another store changed. */
export function RerunScreening({ storeId }: { storeId: string }) {
  const t = useTranslations('screening');
  const router = useRouter();
  const action = useApiAction();
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button
          variant="secondary"
          size="sm"
          loading={action.pending}
          onClick={() => {
            void action
              .run(() => apiRequest(`/v1/admin/stores/${storeId}/screening`, { body: {} }))
              .then((done) => {
                if (done) router.refresh();
              });
          }}
        >
          <RefreshCw aria-hidden className="size-4" />
          {t('rerun')}
        </Button>
      </div>
      <FormError code={action.error} />
    </div>
  );
}

type Choice<T extends string> = {
  value: T;
  label: string;
  variant: 'primary' | 'danger' | 'secondary';
};

/** Two outcomes, each needing a written note: used for appeals and reports. */
function OutcomeForm<T extends string>({
  label,
  hint,
  choices,
  onSend,
}: {
  label: string;
  hint: string;
  choices: Choice<T>[];
  onSend: (value: T, note: string) => Promise<unknown>;
}) {
  const t = useTranslations('screening');
  const router = useRouter();
  const action = useApiAction();
  const [note, setNote] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [chosen, setChosen] = useState<T | null>(null);

  async function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chosen) return;
    if (note.trim().length < 5) {
      setInvalid(true);
      return;
    }
    const done = await action.run(() => onSend(chosen, note.trim()));
    if (done !== undefined) router.refresh();
  }

  return (
    <ClientForm onSubmit={onSubmit} className="flex flex-col gap-3">
      <TextareaField
        label={label}
        hint={hint}
        name="note"
        rows={2}
        required
        value={note}
        error={invalid ? t('noteRequired') : undefined}
        onChange={(event) => {
          setNote(event.target.value);
          setInvalid(false);
        }}
      />
      <div className="flex flex-wrap gap-2">
        {choices.map((choice) => (
          <Button
            key={choice.value}
            type="submit"
            size="sm"
            variant={choice.variant}
            loading={action.pending && chosen === choice.value}
            disabled={action.pending}
            onClick={() => {
              setChosen(choice.value);
            }}
          >
            {choice.variant === 'danger' ? (
              <CircleX aria-hidden className="size-4" />
            ) : (
              <CircleCheck aria-hidden className="size-4" />
            )}
            {choice.label}
          </Button>
        ))}
      </div>
      <FormError code={action.error} />
    </ClientForm>
  );
}

export function DecideAppeal({ appeal }: { appeal: Appeal }) {
  const t = useTranslations('screening');
  return (
    <OutcomeForm
      label={t('appealResponse')}
      hint={t('appealResponseHint')}
      choices={[
        { value: 'GRANTED', label: t('grantAppeal'), variant: 'primary' },
        { value: 'DENIED', label: t('denyAppeal'), variant: 'danger' },
      ]}
      onSend={(outcome, response) =>
        apiRequest(`/v1/admin/appeals/${appeal.id}/decide`, { body: { outcome, response } })
      }
    />
  );
}

export function ResolveReport({ report }: { report: StoreReport }) {
  const t = useTranslations('screening');
  return (
    <OutcomeForm
      label={t('reportNote')}
      hint={t('reportNoteHint')}
      choices={[
        { value: 'ACTIONED', label: t('markActioned'), variant: 'secondary' },
        { value: 'DISMISSED', label: t('dismiss'), variant: 'danger' },
      ]}
      onSend={(outcome, note) =>
        apiRequest(`/v1/admin/reports/${report.id}/resolve`, { body: { outcome, note } })
      }
    />
  );
}
