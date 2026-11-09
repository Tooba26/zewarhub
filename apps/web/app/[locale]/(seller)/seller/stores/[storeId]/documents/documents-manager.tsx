'use client';

import {
  DOCUMENT_TYPES,
  MAX_DOCUMENT_BYTES,
  type FileSummary,
  type UploadTicket,
} from '@zewarhub/contracts';
import {
  CircleAlert,
  CircleCheck,
  Download,
  FileText,
  LoaderCircle,
  Lock,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/client-form';
import { Case, GemChip } from '@/components/ui/content';
import { Alert, Badge } from '@/components/ui/feedback';
import { useRouter } from '@/i18n/navigation';
import { apiRequest } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber } from '@/lib/format';

const ACCEPT = new Set<string>(DOCUMENT_TYPES);

/** Uploads with the signed form straight to storage, reporting progress as it goes. */
function sendToStorage(ticket: UploadTicket, file: File, onProgress: (share: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const body = new FormData();
    for (const [name, value] of Object.entries(ticket.fields)) body.append(name, value);
    body.append('file', file);
    const request = new XMLHttpRequest();
    request.open('POST', ticket.url);
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    });
    request.addEventListener('load', () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new Error(`Storage answered ${String(request.status)}`));
    });
    request.addEventListener('error', () => {
      reject(new Error('Network error'));
    });
    request.send(body);
  });
}

export function DocumentsManager({
  storeId,
  files,
  canUpload,
}: {
  storeId: string;
  files: FileSummary[];
  canUpload: boolean;
}) {
  const t = useTranslations('seller');
  const locale = useLocale();
  const router = useRouter();
  const hydrated = useHydrated();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const link = useApiAction();
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<{ name: string; share: number } | null>(null);
  const [problem, setProblem] = useState<'wrongType' | 'tooLarge' | 'uploadFailed' | null>(null);
  const removal = useApiAction();
  const [confirming, setConfirming] = useState<string | null>(null);

  // While anything is being checked, refresh until it settles.
  const checking = files.some((file) => file.status === 'SCANNING');
  useEffect(() => {
    if (!checking) return;
    const timer = setInterval(() => {
      router.refresh();
    }, 1500);
    return () => {
      clearInterval(timer);
    };
  }, [checking, router]);

  async function upload(file: File) {
    setProblem(null);
    if (!ACCEPT.has(file.type)) {
      setProblem('wrongType');
      return;
    }
    if (file.size > MAX_DOCUMENT_BYTES || file.size === 0) {
      setProblem('tooLarge');
      return;
    }
    setProgress({ name: file.name, share: 0 });
    try {
      const ticket = await apiRequest<UploadTicket>(`/v1/stores/${storeId}/files`, {
        body: {
          purpose: 'VERIFICATION_DOCUMENT',
          fileName: file.name,
          contentType: file.type,
          sizeBytes: file.size,
        },
      });
      await sendToStorage(ticket, file, (share) => {
        setProgress({ name: file.name, share });
      });
      await apiRequest(`/v1/stores/${storeId}/files/${ticket.fileId}/complete`, { body: {} });
      router.refresh();
    } catch {
      setProblem('uploadFailed');
    } finally {
      setProgress(null);
      if (input.current) input.current.value = '';
    }
  }

  async function remove(file: FileSummary) {
    const done = await removal.run(async () => {
      await apiRequest(`/v1/stores/${storeId}/files/${file.id}`, { method: 'DELETE' });
      return true;
    });
    setConfirming(null);
    if (done) router.refresh();
  }

  async function download(file: FileSummary) {
    const result = await link.run(() =>
      apiRequest<{ url: string }>(`/v1/stores/${storeId}/files/${file.id}/link`, { body: {} }),
    );
    // The link always downloads and expires within a minute, so it is used straight away.
    if (result) window.location.assign(result.url);
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) void upload(file);
  }

  return (
    <div className="flex flex-col gap-6">
      {canUpload ? (
        <label
          htmlFor={inputId}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => {
            setDragging(false);
          }}
          onDrop={onDrop}
          className={cn(
            'case case-sheen gem-amethyst flex cursor-pointer flex-col items-center gap-3 border-2 border-dashed p-8 text-center',
            dragging && 'border-gold',
          )}
        >
          <GemChip icon={UploadCloud} />
          <span className="t-heading">{t('dropTitle')}</span>
          <span className="t-small text-muted">{t('dropHint')}</span>
          <input
            ref={input}
            id={inputId}
            type="file"
            accept={DOCUMENT_TYPES.join(',')}
            disabled={!hydrated || progress !== null}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <span className="btn btn-secondary control-text t-small min-h-9 px-4 py-1 font-medium">
            {t('chooseFile')}
          </span>
          {progress ? (
            <div className="w-full max-w-sm" role="status">
              <p className="t-small mb-1">{t('uploading', { name: progress.name })}</p>
              <div className="bg-sunken h-2 overflow-hidden rounded-full">
                <div
                  className="bg-gold h-2 origin-left rounded-full transition-transform rtl:origin-right"
                  style={{ transform: `scaleX(${String(progress.share)})` }}
                />
              </div>
            </div>
          ) : null}
        </label>
      ) : null}

      {problem ? <Alert tone="danger" title={t(problem)} /> : null}
      <FormError code={link.error ?? removal.error} />

      <p className="t-small text-muted flex items-center gap-2">
        <ShieldCheck aria-hidden className="text-success size-4" />
        {t('checkingNote')}
      </p>

      {files.length === 0 ? (
        <p className="text-muted">{t('documentsEmpty')}</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {files.map((file) => (
            <li key={file.id}>
              <Case
                gem={
                  file.status === 'CLEAN'
                    ? 'emerald'
                    : file.status === 'REJECTED'
                      ? 'ruby'
                      : 'sapphire'
                }
                className="flex h-full flex-col gap-3"
              >
                {canUpload && file.locked ? (
                  <span
                    title={t('lockedHint')}
                    className="bg-sunken text-muted absolute end-3 top-3 z-10 inline-flex items-center gap-1 rounded-full px-2 py-0.5 t-small"
                  >
                    <Lock aria-hidden className="size-3.5" />
                    {t('locked')}
                  </span>
                ) : canUpload ? (
                  <button
                    type="button"
                    aria-label={t('removeName', { name: file.fileName })}
                    title={t('remove')}
                    disabled={!hydrated || removal.pending}
                    onClick={() => {
                      setConfirming(file.id);
                    }}
                    className="remove-x absolute end-3 top-3 z-10"
                  >
                    <X aria-hidden className="size-4" />
                  </button>
                ) : null}
                <div className="flex items-start gap-3 pe-8">
                  <GemChip icon={FileText} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium break-words">{file.fileName}</p>
                    <p className="t-small text-muted">
                      <bdi dir="ltr">
                        {t('sizeKb', {
                          size: formatNumber(Math.ceil(file.sizeBytes / 1024), locale),
                        })}
                      </bdi>
                      {' · '}
                      <time dateTime={file.createdAt}>
                        {formatDate(new Date(file.createdAt), locale)}
                      </time>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge
                    tone={
                      file.status === 'CLEAN'
                        ? 'success'
                        : file.status === 'REJECTED'
                          ? 'danger'
                          : 'info'
                    }
                    icon={
                      file.status === 'CLEAN'
                        ? CircleCheck
                        : file.status === 'REJECTED'
                          ? CircleAlert
                          : LoaderCircle
                    }
                  >
                    {t(`fileStatus.${file.status}`)}
                  </Badge>
                  {file.status === 'CLEAN' ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={t('downloadName', { name: file.fileName })}
                      disabled={!hydrated}
                      onClick={() => {
                        void download(file);
                      }}
                    >
                      <Download aria-hidden className="size-4" />
                      {t('download')}
                    </Button>
                  ) : null}
                </div>
                {confirming === file.id ? (
                  <div
                    role="group"
                    aria-label={t('removeConfirm')}
                    className="bg-danger-soft flex flex-wrap items-center justify-between gap-2 rounded-xl p-3"
                  >
                    <p className="t-small text-danger font-medium">{t('removeConfirm')}</p>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setConfirming(null);
                        }}
                      >
                        {t('removeKeep')}
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        loading={removal.pending}
                        onClick={() => {
                          void remove(file);
                        }}
                      >
                        {t('remove')}
                      </Button>
                    </div>
                  </div>
                ) : null}
                {file.status === 'REJECTED' && file.rejectReason ? (
                  <p className="t-small text-danger">{t(`rejectReasons.${file.rejectReason}`)}</p>
                ) : null}
              </Case>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
