'use client';

import type { VerificationRecord } from '@zewarhub/contracts';
import { BadgeCheck, FileSearch, ShieldCheck, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Alert } from '@/components/ui/feedback';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';

/**
 * Opens the document through the audited staff link, then records one decision. Confirming with
 * the issuer or turning a record down needs a note, kept with the record.
 */
export function VerificationActions({
  id,
  storeId,
  fileId,
}: {
  id: string;
  storeId: string;
  fileId: string;
}) {
  const t = useTranslations('verifications');
  const router = useRouter();
  const [note, setNote] = useState('');
  const [needsNote, setNeedsNote] = useState(false);
  const open = useApiAction();
  const decide = useApiAction();

  async function view() {
    const link = await open.run(() =>
      apiRequest<{ url: string }>(
        `/v1/admin/stores/${storeId}/files/${fileId}/link?reason=${encodeURIComponent('Certificate or hallmark review')}`,
        { body: {} },
      ),
    );
    if (link) window.open(link.url, '_blank', 'noopener');
  }

  async function record(decision: 'DOCUMENT_REVIEWED' | 'ISSUER_CONFIRMED' | 'REJECTED') {
    const text = note.trim();
    if (decision !== 'DOCUMENT_REVIEWED' && text.length < 5) {
      setNeedsNote(true);
      return;
    }
    const done = await decide.run(() =>
      apiRequest<VerificationRecord>(`/v1/admin/verifications/${id}/decision`, {
        body: { decision, ...(text ? { note: text } : {}) },
      }),
    );
    if (done) router.refresh();
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button variant="secondary" size="sm" onClick={() => void view()} loading={open.pending}>
          <FileSearch aria-hidden className="size-4" />
          {t('viewDocument')}
        </Button>
      </div>
      <TextField
        label={t('note')}
        hint={t('noteHint')}
        value={note}
        maxLength={500}
        error={needsNote && note.trim().length < 5 ? t('noteRequired') : undefined}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void record('DOCUMENT_REVIEWED')} loading={decide.pending}>
          <BadgeCheck aria-hidden className="size-4" />
          {t('markReviewed')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void record('ISSUER_CONFIRMED')}
          loading={decide.pending}
        >
          <ShieldCheck aria-hidden className="size-4" />
          {t('markConfirmed')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void record('REJECTED')}
          loading={decide.pending}
        >
          <X aria-hidden className="size-4" />
          {t('turnDown')}
        </Button>
      </div>
      {open.error || decide.error ? <Alert tone="danger" title={t('failed')} /> : null}
    </div>
  );
}
