'use client';

import {
  VERIFICATION_KINDS,
  type FileSummary,
  type UploadTicket,
  type VerificationKind,
  type VerificationRecord,
} from '@zewarhub/contracts';
import { BadgeCheck, FileText, Plus, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case, Figure, GemChip } from '@/components/ui/content';
import { SelectField, TextField } from '@/components/ui/field';
import { Alert, Badge, type Tone } from '@/components/ui/feedback';
import { apiRequest } from '@/lib/api-client';
import { formatDate } from '@/lib/format';

const LEVEL = {
  SELLER_DECLARED: { tone: 'neutral' as Tone, icon: UserRound },
  DOCUMENT_REVIEWED: { tone: 'info' as Tone, icon: BadgeCheck },
  ISSUER_CONFIRMED: { tone: 'success' as Tone, icon: ShieldCheck },
};

const ACCEPTED = 'application/pdf,image/jpeg,image/png';

/**
 * Certificates and hallmarks for a product. Each says who checked it: the seller alone, ZewarHub
 * staff from the document, or the issuer itself. A document goes through the same safe upload as
 * verification documents.
 */
export function VerificationsPanel({
  storeId,
  productId,
  editable,
}: {
  storeId: string;
  productId: string;
  editable: boolean;
}) {
  const t = useTranslations('certificates');
  const locale = useLocale();
  const [records, setRecords] = useState<VerificationRecord[]>([]);
  const [kind, setKind] = useState<VerificationKind>('CERTIFICATE');
  const [issuer, setIssuer] = useState('');
  const [number, setNumber] = useState('');
  const [issuedOn, setIssuedOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [stage, setStage] = useState<'idle' | 'uploading' | 'checking'>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const action = useApiAction();
  const base = `/v1/stores/${storeId}/verifications`;

  useEffect(() => {
    apiRequest<VerificationRecord[]>(`${base}/products/${productId}`)
      .then(setRecords)
      .catch(() => {
        setProblem(t('failed'));
      });
  }, [base, productId, t]);

  /** Uploads straight to storage, then waits until the file has passed its checks. */
  async function upload(doc: File): Promise<string | null> {
    setStage('uploading');
    const ticket = await apiRequest<UploadTicket>(`${base}/uploads`, {
      body: { fileName: doc.name, contentType: doc.type, sizeBytes: doc.size },
    });
    const form = new FormData();
    for (const [name, value] of Object.entries(ticket.fields)) form.append(name, value);
    form.append('file', doc);
    const sent = await fetch(ticket.url, { method: 'POST', body: form });
    if (!sent.ok) return null;
    await apiRequest(`${base}/uploads/${ticket.fileId}/complete`, { body: {} });
    setStage('checking');
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      const summary = await apiRequest<FileSummary>(`${base}/uploads/${ticket.fileId}`);
      if (summary.status === 'CLEAN') return ticket.fileId;
      if (summary.status === 'REJECTED') return null;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    return null;
  }

  async function add(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem(null);
    if (issuer.trim().length < 2 || number.trim().length < 1) {
      setProblem(t('incomplete'));
      return;
    }
    const created = await action.run(async () => {
      const fileId = file ? await upload(file) : null;
      if (file && !fileId) throw new Error('upload');
      return apiRequest<VerificationRecord>(`${base}/products/${productId}`, {
        body: {
          kind,
          issuer: issuer.trim(),
          number: number.trim(),
          issuedOn: issuedOn || null,
          fileId,
        },
      });
    });
    setStage('idle');
    if (!created) {
      setProblem(file ? t('uploadFailed') : t('failed'));
      return;
    }
    setRecords((list) => [...list, created]);
    setIssuer('');
    setNumber('');
    setIssuedOn('');
    setFile(null);
  }

  async function remove(id: string) {
    const done = await action.run(() =>
      apiRequest(`${base}/products/${productId}/${id}`, { method: 'DELETE' }).then(() => true),
    );
    if (done) setRecords((list) => list.filter((r) => r.id !== id));
  }

  return (
    <Case gem="jade" className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <GemChip icon={BadgeCheck} />
        <div>
          <h2 className="t-heading">{t('title')}</h2>
          <p className="t-small text-muted">{t('lead')}</p>
        </div>
      </div>

      {records.length === 0 ? (
        <p className="text-muted">{t('none')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {records.map((r) => {
            const level = LEVEL[r.level];
            return (
              <li
                key={r.id}
                className="bg-sunken flex flex-wrap items-center gap-3 rounded-xl px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {t(`kinds.${r.kind}`)}: {r.issuer}
                  </p>
                  <p className="t-small text-muted">
                    <Figure>{r.number}</Figure>
                    {r.issuedOn
                      ? ` · ${formatDate(new Date(`${r.issuedOn}T00:00:00Z`), locale)}`
                      : ''}
                    {r.hasDocument ? (
                      <>
                        {' · '}
                        <FileText aria-hidden className="inline size-3.5" /> {t('hasDocument')}
                      </>
                    ) : null}
                  </p>
                  {r.rejectedNote ? (
                    <p className="t-small text-danger">
                      {t('turnedDown', { note: r.rejectedNote })}
                    </p>
                  ) : null}
                </div>
                <Badge tone={level.tone} icon={level.icon}>
                  {t(`levels.${r.level}`)}
                </Badge>
                {editable ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void remove(r.id)}
                    aria-label={t('remove', { number: r.number })}
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {editable ? (
        <form onSubmit={(e) => void add(e)} className="flex flex-col gap-3" noValidate>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label={t('kind')}
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as VerificationKind);
              }}
            >
              {VERIFICATION_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`kinds.${k}`)}
                </option>
              ))}
            </SelectField>
            <TextField
              label={t('issuer')}
              hint={t('issuerHint')}
              value={issuer}
              maxLength={120}
              onChange={(e) => {
                setIssuer(e.target.value);
              }}
            />
            <TextField
              label={t('number')}
              value={number}
              maxLength={80}
              dir="ltr"
              onChange={(e) => {
                setNumber(e.target.value);
              }}
            />
            <TextField
              label={t('issuedOn')}
              type="date"
              value={issuedOn}
              dir="ltr"
              onChange={(e) => {
                setIssuedOn(e.target.value);
              }}
            />
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-medium">{t('document')}</span>
            <span className="t-small text-muted">{t('documentHint')}</span>
            <input
              type="file"
              accept={ACCEPTED}
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
              }}
              className="t-small"
            />
          </label>
          {problem ? <Alert tone="danger" title={problem} /> : null}
          <div>
            <Button type="submit" variant="secondary" loading={action.pending}>
              <Plus aria-hidden className="size-4" />
              {stage === 'uploading'
                ? t('uploading')
                : stage === 'checking'
                  ? t('checking')
                  : t('add')}
            </Button>
          </div>
        </form>
      ) : null}
      <p className="t-small text-muted">{t('disclaimer')}</p>
    </Case>
  );
}
