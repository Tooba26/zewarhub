'use client';

import {
  TRY_ON_KINDS,
  TRY_ON_MAX_MM,
  TRY_ON_MAX_SIDE,
  TRY_ON_MIN_MM,
  type TryOnAsset,
  type TryOnKind,
  type TryOnTicket,
} from '@zewarhub/contracts';
import { ImagePlus, Scissors, Trash2, WandSparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case, Figure, GemChip } from '@/components/ui/content';
import { Alert, Badge, Skeleton } from '@/components/ui/feedback';
import { Checkbox, SelectField, TextField } from '@/components/ui/field';
import { apiRequest } from '@/lib/api-client';
import { removeBackground } from '@/lib/cut-out';
import { sendToStorage } from '@/lib/upload';

const POLL_MS = 1500;
const DEFAULT_TOLERANCE = 28;

/**
 * The seller's tool for a try-on image: it cuts the piece out of a photo in the browser, the
 * seller checks the result and gives the piece's real size, and only then is it sent.
 */
export function TryOnPanel({
  storeId,
  productId,
  editable,
}: {
  storeId: string;
  productId: string;
  editable: boolean;
}) {
  const t = useTranslations('tryOn');
  const base = `/v1/stores/${storeId}/products/${productId}/try-on`;
  const [asset, setAsset] = useState<TryOnAsset | null | undefined>(undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [source, setSource] = useState<ImageData | null>(null);
  const [tolerance, setTolerance] = useState(DEFAULT_TOLERANCE);
  const [insideToo, setInsideToo] = useState(false);
  const [kind, setKind] = useState<TryOnKind>('EARRING');
  const [size, setSize] = useState('');
  const [problem, setProblem] = useState<'size' | 'photo' | 'unreadable' | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const save = useApiAction();

  const load = useCallback(async () => {
    const { tryOn } = await apiRequest<{ tryOn: TryOnAsset | null }>(base);
    setAsset(tryOn);
    return tryOn;
  }, [base]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const tryOn = await load();
        if (alive && tryOn?.status === 'PROCESSING') timer = setTimeout(() => void tick(), POLL_MS);
      } catch {
        if (alive) setLoadFailed(true);
      }
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [load]);

  // Redraw the cut-out whenever the photo or a setting changes.
  useEffect(() => {
    const canvas = preview.current;
    if (!canvas || !source) return;
    const copy = new ImageData(new Uint8ClampedArray(source.data), source.width, source.height);
    removeBackground(copy, tolerance, insideToo);
    canvas.width = copy.width;
    canvas.height = copy.height;
    canvas.getContext('2d')?.putImageData(copy, 0, 0);
  }, [source, tolerance, insideToo]);

  async function choose(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, TRY_ON_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext('2d');
      context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      setSource(context?.getImageData(0, 0, canvas.width, canvas.height) ?? null);
    } catch {
      setSource(null);
      setProblem('unreadable');
    }
  }

  async function submit() {
    const longSideMm = Number(size);
    if (!preview.current || !source) {
      setProblem('photo');
      return;
    }
    if (!Number.isInteger(longSideMm) || longSideMm < TRY_ON_MIN_MM || longSideMm > TRY_ON_MAX_MM) {
      setProblem('size');
      return;
    }
    setProblem(null);
    const canvas = preview.current;
    const done = await save.run(async () => {
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/png');
      });
      if (!blob) throw new Error('Could not prepare the image');
      const ticket = await apiRequest<TryOnTicket>(`${base}/uploads`, {
        body: { kind, longSideMm, sizeBytes: blob.size },
      });
      await sendToStorage(
        ticket,
        new File([blob], 'try-on.png', { type: 'image/png' }),
        () => undefined,
      );
      return apiRequest<TryOnAsset>(`${base}/complete`, { method: 'POST' });
    });
    if (!done) return;
    setAsset(done);
    setSource(null);
    if (picker.current) picker.current.value = '';
    // Checked in the background: ask until it is ready or turned away.
    const wait = async () => {
      const tryOn = await load().catch(() => null);
      if (tryOn?.status === 'PROCESSING') setTimeout(() => void wait(), POLL_MS);
    };
    void wait();
  }

  async function remove() {
    const gone = await save.run(async () => {
      await apiRequest(base, { method: 'DELETE' });
      return true;
    });
    if (gone) setAsset(null);
  }

  return (
    <Case gem="rose" className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="t-heading">{t('sellerTitle')}</h2>
          <p className="text-muted">{t('sellerLead')}</p>
        </div>
        <GemChip icon={WandSparkles} />
      </div>

      {loadFailed ? (
        <div role="alert">
          <Alert tone="danger" title={t('loadFailed')} />
        </div>
      ) : asset === undefined ? (
        <Skeleton className="h-24 w-full" />
      ) : asset === null ? (
        <p className="text-muted">{t('none')}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-4" role="status">
          {asset.url ? (
            // A short-lived signed link, so the image optimiser cannot cache it.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={asset.url}
              alt={t('currentAlt')}
              className="checker border-rule size-28 rounded-xl border object-contain p-2"
            />
          ) : null}
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  asset.status === 'READY'
                    ? 'success'
                    : asset.status === 'PROCESSING' || asset.status === 'AWAITING_UPLOAD'
                      ? 'info'
                      : 'danger'
                }
              >
                {t(`status_${asset.status}`)}
              </Badge>
              <span>{t(`kind_${asset.kind}`)}</span>
            </div>
            {asset.status === 'REJECTED' && asset.rejectReason ? (
              <p className="text-danger t-small">{t(`reject_${asset.rejectReason}`)}</p>
            ) : null}
            {asset.widthMm && asset.heightMm ? (
              <p className="t-small text-muted">
                {t('realSize')}{' '}
                <Figure>
                  {asset.widthMm} × {asset.heightMm} mm
                </Figure>
              </p>
            ) : null}
            {editable ? (
              <div>
                <Button
                  variant="ghost"
                  size="sm"
                  loading={save.pending}
                  onClick={() => void remove()}
                >
                  <Trash2 aria-hidden className="size-4" />
                  {t('remove')}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {editable ? (
        <div className="border-rule flex flex-col gap-4 border-t pt-5">
          <p className="font-medium">{asset ? t('replace') : t('make')}</p>
          <ol className="t-small text-muted list-decimal ps-5">
            <li>{t('tip1')}</li>
            <li>{t('tip2')}</li>
            <li>{t('tip3')}</li>
          </ol>
          <input
            ref={picker}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label={t('choosePhoto')}
            className="sr-only"
            onChange={(event) => void choose(event.target.files?.[0])}
          />
          <div>
            <Button variant="secondary" onClick={() => picker.current?.click()}>
              <ImagePlus aria-hidden className="size-4" />
              {t('choosePhoto')}
            </Button>
          </div>
          {problem === 'unreadable' ? (
            <p role="alert" className="text-danger t-small">
              {t('unreadable')}
            </p>
          ) : null}

          {source ? (
            <div className="flex flex-col gap-4 md:flex-row">
              <canvas
                ref={preview}
                role="img"
                aria-label={t('previewAlt')}
                className="checker border-rule max-h-80 w-full max-w-xs rounded-xl border object-contain"
              />
              <div className="flex flex-1 flex-col gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="font-medium">{t('tolerance')}</span>
                  <input
                    type="range"
                    min={4}
                    max={90}
                    value={tolerance}
                    className="accent-accent min-h-11"
                    onChange={(event) => {
                      setTolerance(Number(event.target.value));
                    }}
                  />
                  <span className="t-small text-muted">{t('toleranceHint')}</span>
                </label>
                <Checkbox
                  label={t('insideToo')}
                  checked={insideToo}
                  onChange={(event) => {
                    setInsideToo(event.target.checked);
                  }}
                />
                <SelectField
                  label={t('kind')}
                  hint={kind === 'EARRING' ? t('kindEarringHint') : undefined}
                  value={kind}
                  onChange={(event) => {
                    setKind(event.target.value as TryOnKind);
                  }}
                >
                  {TRY_ON_KINDS.map((value) => (
                    <option key={value} value={value}>
                      {t(`kind_${value}`)}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  label={t('longSide')}
                  hint={t('longSideHint')}
                  inputMode="numeric"
                  dir="ltr"
                  required
                  className="max-w-40"
                  value={size}
                  error={problem === 'size' ? t('longSideInvalid') : undefined}
                  onChange={(event) => {
                    setSize(event.target.value);
                    setProblem(null);
                  }}
                />
                <FormError code={save.error} />
                <div>
                  <Button loading={save.pending} onClick={() => void submit()}>
                    <Scissors aria-hidden className="size-4" />
                    {t('saveCutOut')}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </Case>
  );
}
