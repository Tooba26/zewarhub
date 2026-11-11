'use client';

import { AI_DISCLOSURES, type AiDisclosure, type DisputeSummary } from '@zewarhub/contracts';
import { CircleCheck, CircleX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { ClientForm } from '@/components/ui/client-form';
import { SelectField, TextareaField } from '@/components/ui/field';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

const MIN_NOTE = 10;

/** Upholding corrects the disclosure to what staff chose; dismissing keeps the seller's. */
export function ResolveDispute({ dispute }: { dispute: DisputeSummary }) {
  const t = useTranslations('disputes');
  const media = useTranslations('catalog.media');
  const router = useRouter();
  const action = useApiAction();
  const [note, setNote] = useState('');
  const [corrected, setCorrected] = useState<AiDisclosure>(dispute.suggested);
  const [invalid, setInvalid] = useState(false);
  const [chosen, setChosen] = useState<'UPHELD' | 'DISMISSED' | null>(null);

  async function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chosen) return;
    if (note.trim().length < MIN_NOTE) {
      setInvalid(true);
      return;
    }
    const body =
      chosen === 'UPHELD'
        ? { outcome: chosen, corrected, note: note.trim() }
        : { outcome: chosen, note: note.trim() };
    const done = await action.run(() =>
      apiRequest(`/v1/admin/disputes/${dispute.id}/resolve`, { body }),
    );
    if (done !== undefined) router.refresh();
  }

  return (
    <ClientForm onSubmit={onSubmit} className="flex flex-col gap-3">
      <SelectField
        label={t('correctTo')}
        hint={t('correctToHint')}
        value={corrected}
        onChange={(event) => {
          setCorrected(event.target.value as AiDisclosure);
        }}
      >
        {AI_DISCLOSURES.map((value) => (
          <option key={value} value={value}>
            {media(`disclosures.${value}`)}
          </option>
        ))}
      </SelectField>
      <TextareaField
        label={t('note')}
        hint={t('noteHint', { count: MIN_NOTE })}
        rows={2}
        required
        value={note}
        error={invalid ? t('noteRequired', { count: MIN_NOTE }) : undefined}
        onChange={(event) => {
          setNote(event.target.value);
          setInvalid(false);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          loading={action.pending && chosen === 'UPHELD'}
          disabled={action.pending}
          onClick={() => {
            setChosen('UPHELD');
          }}
        >
          <CircleCheck aria-hidden className="size-4" />
          {t('uphold')}
        </Button>
        <Button
          type="submit"
          size="sm"
          variant="danger"
          loading={action.pending && chosen === 'DISMISSED'}
          disabled={action.pending}
          onClick={() => {
            setChosen('DISMISSED');
          }}
        >
          <CircleX aria-hidden className="size-4" />
          {t('dismiss')}
        </Button>
      </div>
      <FormError code={action.error} />
    </ClientForm>
  );
}
