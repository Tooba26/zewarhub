'use client';

import {
  AI_DISCLOSURES,
  isVideoType,
  MAX_MEDIA_PER_PRODUCT,
  maxBytesFor,
  MEDIA_TYPES,
  type AiDisclosure,
  type MediaItem,
  type MediaUploadTicket,
} from '@zewarhub/contracts';
import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  Film,
  GripVertical,
  ImagePlus,
  LoaderCircle,
  Scale,
  ShieldQuestion,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/client-form';
import { GemChip } from '@/components/ui/content';
import { Alert, Badge } from '@/components/ui/feedback';
import { SelectField, TextField } from '@/components/ui/field';
import { ApiError, apiRequest } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { sendToStorage } from '@/lib/upload';

const ACCEPT = new Set<string>(MEDIA_TYPES);
const POLL_MS = 1200;

type Pending = { key: string; name: string; share: number; problem: string | null };

/**
 * Photos and videos for one product. Every upload needs an answer about AI first, with nothing
 * chosen in advance. Order is set by dragging, or with the move buttons from the keyboard.
 */
export function MediaPanel({
  storeId,
  productId,
  initial,
  editable,
  onChange,
}: {
  storeId: string;
  productId: string;
  initial: MediaItem[];
  editable: boolean;
  onChange: (media: MediaItem[]) => void;
}) {
  const t = useTranslations('catalog.media');
  const locale = useLocale();
  const hydrated = useHydrated();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const disclosureGroup = useRef<HTMLFieldSetElement>(null);
  const [media, setMedia] = useState(initial);
  const [disclosure, setDisclosure] = useState<AiDisclosure | null>(null);
  const [needDisclosure, setNeedDisclosure] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const base = `/v1/stores/${storeId}/products/${productId}/media`;

  function publish(next: MediaItem[]) {
    setMedia(next);
    onChange(next);
  }

  // Follow processing until each upload is ready or refused.
  const processing = media.some((m) => m.status === 'PROCESSING');
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => {
      void apiRequest<MediaItem[]>(base)
        .then((fresh) => {
          setMedia(fresh);
          if (!fresh.some((m) => m.status === 'PROCESSING')) onChange(fresh);
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [processing, base, onChange]);

  const live = media.filter((m) => m.status !== 'REJECTED' && m.status !== 'FAILED');
  const full = live.length + pending.length >= MAX_MEDIA_PER_PRODUCT;

  async function uploadOne(file: File, chosen: AiDisclosure) {
    const key = `${file.name}-${String(Date.now())}-${String(Math.random())}`;
    const fail = (message: string) => {
      setPending((current) =>
        current.map((p) => (p.key === key ? { ...p, problem: message, share: 0 } : p)),
      );
    };
    setPending((current) => [...current, { key, name: file.name, share: 0, problem: null }]);
    if (!ACCEPT.has(file.type)) {
      fail(t('wrongType'));
      return;
    }
    if (file.size === 0 || file.size > maxBytesFor(file.type)) {
      fail(isVideoType(file.type) ? t('videoTooLarge') : t('photoTooLarge'));
      return;
    }
    try {
      const ticket = await apiRequest<MediaUploadTicket>(`${base}/uploads`, {
        body: {
          fileName: file.name,
          contentType: file.type,
          sizeBytes: file.size,
          aiDisclosure: chosen,
        },
      });
      await sendToStorage(ticket, file, (share) => {
        setPending((current) => current.map((p) => (p.key === key ? { ...p, share } : p)));
      });
      const item = await apiRequest<MediaItem>(`${base}/${ticket.mediaId}/complete`, { body: {} });
      setPending((current) => current.filter((p) => p.key !== key));
      setMedia((current) => [...current.filter((m) => m.id !== item.id), item]);
      setAnnouncement(t('uploaded', { name: file.name }));
    } catch (error) {
      fail(
        error instanceof ApiError && error.problem.detail
          ? error.problem.detail
          : t('uploadFailed'),
      );
    }
  }

  function start(files: FileList | File[]) {
    setProblem(null);
    if (!disclosure) {
      setNeedDisclosure(true);
      disclosureGroup.current?.focus();
      if (input.current) input.current.value = '';
      return;
    }
    const room = MAX_MEDIA_PER_PRODUCT - live.length - pending.length;
    const chosen = Array.from(files).slice(0, Math.max(room, 0));
    if (chosen.length < files.length) setProblem(t('tooMany', { count: MAX_MEDIA_PER_PRODUCT }));
    for (const file of chosen) void uploadOne(file, disclosure);
    if (input.current) input.current.value = '';
  }

  async function reorder(order: string[]) {
    const previous = media;
    const byId = new Map(media.map((m) => [m.id, m]));
    setMedia(order.flatMap((id) => (byId.has(id) ? [byId.get(id) as MediaItem] : [])));
    try {
      publish(await apiRequest<MediaItem[]>(`${base}/order`, { method: 'PUT', body: { order } }));
    } catch {
      setMedia(previous);
      setProblem(t('reorderFailed'));
    }
  }

  function move(id: string, by: -1 | 1) {
    const order = media.map((m) => m.id);
    const from = order.indexOf(id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= order.length) return;
    order.splice(to, 0, ...order.splice(from, 1));
    void reorder(order);
    setAnnouncement(t('moved', { position: formatNumber(to + 1, locale) }));
  }

  function dropOn(targetId: string) {
    if (!dragId || dragId === targetId) return;
    const order = media.map((m) => m.id);
    const from = order.indexOf(dragId);
    const to = order.indexOf(targetId);
    order.splice(to, 0, ...order.splice(from, 1));
    setDragId(null);
    void reorder(order);
  }

  async function update(
    item: MediaItem,
    body: Partial<Pick<MediaItem, 'aiDisclosure' | 'altEn' | 'altUr'>>,
  ) {
    try {
      const saved = await apiRequest<MediaItem>(`${base}/${item.id}`, { method: 'PATCH', body });
      publish(media.map((m) => (m.id === saved.id ? saved : m)));
    } catch {
      setProblem(t('saveFailed'));
    }
  }

  async function remove(item: MediaItem) {
    setConfirming(null);
    try {
      await apiRequest(`${base}/${item.id}`, { method: 'DELETE' });
      publish(media.filter((m) => m.id !== item.id));
      setAnnouncement(t('removed'));
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.code === 'PUBLISH_BLOCKED'
          ? t('keepOne')
          : t('removeFailed'),
      );
    }
  }

  function onDropFiles(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length > 0) start(event.dataTransfer.files);
  }

  return (
    <div className="flex flex-col gap-5">
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {editable ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <fieldset
            ref={disclosureGroup}
            tabIndex={-1}
            aria-describedby={needDisclosure ? `${inputId}-need` : undefined}
            className={cn(
              'hl bg-sunken flex flex-col gap-2 rounded-2xl p-4',
              needDisclosure && !disclosure && 'ring-danger ring-2',
            )}
          >
            <legend className="sr-only">{t('disclosureQuestion')}</legend>
            <p aria-hidden className="flex items-center gap-2 font-medium">
              <Sparkles className="text-gold size-4" />
              {t('disclosureQuestion')}
            </p>
            <p className="t-small text-muted">{t('disclosureLead')}</p>
            {AI_DISCLOSURES.map((value) => (
              <label
                key={value}
                className={cn(
                  'hl queue-chip flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2 has-focus-visible:outline-2',
                  disclosure === value ? 'queue-chip-active gem-emerald' : 'border-rule',
                )}
              >
                <input
                  type="radio"
                  name={`${inputId}-disclosure`}
                  value={value}
                  checked={disclosure === value}
                  onChange={() => {
                    setDisclosure(value);
                    setNeedDisclosure(false);
                  }}
                  className="accent-accent mt-1 size-4 shrink-0"
                />
                <span>
                  <span className="block font-medium">{t(`disclosures.${value}`)}</span>
                  <span className="t-small text-muted block">{t(`disclosureHints.${value}`)}</span>
                </span>
              </label>
            ))}
            {needDisclosure && !disclosure ? (
              <p id={`${inputId}-need`} className="t-small text-danger flex items-center gap-1.5">
                <CircleAlert aria-hidden className="size-4" />
                {t('disclosureRequired')}
              </p>
            ) : null}
          </fieldset>

          <label
            htmlFor={inputId}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => {
              setDragging(false);
            }}
            onDrop={onDropFiles}
            className={cn(
              'case case-sheen gem-ruby flex min-h-48 cursor-pointer flex-col items-center justify-center gap-3 border-2 border-dashed p-6 text-center transition-colors',
              dragging && 'border-gold',
              (full || !hydrated) && 'cursor-not-allowed opacity-60',
            )}
          >
            <GemChip icon={ImagePlus} />
            <span className="t-heading">{t('dropTitle')}</span>
            <span className="t-small text-muted">
              {t('dropHint', { count: MAX_MEDIA_PER_PRODUCT })}
            </span>
            <input
              ref={input}
              id={inputId}
              type="file"
              multiple
              accept={MEDIA_TYPES.join(',')}
              disabled={!hydrated || full}
              className="sr-only"
              onChange={(event) => {
                if (event.target.files?.length) start(event.target.files);
              }}
            />
          </label>
        </div>
      ) : null}

      {problem ? <Alert tone="danger" title={problem} /> : null}

      {pending.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label={t('uploading')}>
          {pending.map((p) => (
            <li key={p.key} className="bg-sunken flex flex-col gap-1.5 rounded-xl px-3 py-2">
              <span className="flex items-center justify-between gap-2">
                <span className="truncate">{p.name}</span>
                {p.problem ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPending((current) => current.filter((x) => x.key !== p.key));
                    }}
                  >
                    {t('dismiss')}
                  </Button>
                ) : (
                  <span className="t-small text-muted">
                    {formatNumber(Math.round(p.share * 100), locale)}%
                  </span>
                )}
              </span>
              {p.problem ? (
                <span className="t-small text-danger">{p.problem}</span>
              ) : (
                <progress className="h-1.5 w-full" max={1} value={p.share} aria-label={p.name} />
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {media.length === 0 && pending.length === 0 ? (
        <p className="text-muted">{t('empty')}</p>
      ) : (
        <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label={t('listLabel')}>
          {media.map((item, index) => (
            <li
              key={item.id}
              draggable={editable && item.status === 'READY'}
              onDragStart={() => {
                setDragId(item.id);
              }}
              onDragOver={(event) => {
                if (dragId) event.preventDefault();
              }}
              onDrop={() => {
                dropOn(item.id);
              }}
              onDragEnd={() => {
                setDragId(null);
              }}
              className={cn(
                'case flex flex-col overflow-hidden p-0 transition-transform duration-200',
                dragId === item.id && 'scale-95 opacity-60',
              )}
            >
              <MediaPreview item={item} cover={index === 0} />
              <div className="flex flex-1 flex-col gap-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="t-small text-muted truncate">{item.fileName}</span>
                  {editable && item.status === 'READY' ? (
                    <GripVertical aria-hidden className="text-muted size-4 shrink-0 cursor-grab" />
                  ) : null}
                </div>
                <StatusLine item={item} />
                {item.mismatch || item.dispute ? <SignalNotice item={item} /> : null}
                {editable && item.status !== 'REJECTED' && item.status !== 'FAILED' ? (
                  <>
                    <SelectField
                      label={t('disclosureLabel')}
                      value={item.aiDisclosure}
                      onChange={(event) => {
                        void update(item, { aiDisclosure: event.target.value as AiDisclosure });
                      }}
                    >
                      {AI_DISCLOSURES.map((value) => (
                        <option key={value} value={value}>
                          {t(`disclosures.${value}`)}
                        </option>
                      ))}
                    </SelectField>
                    {item.kind === 'IMAGE' ? (
                      <>
                        <TextField
                          label={t('altEn')}
                          hint={t('altHint')}
                          defaultValue={item.altEn ?? ''}
                          maxLength={200}
                          lang="en"
                          dir="ltr"
                          onBlur={(event) => {
                            const value = event.target.value.trim() || null;
                            if (value !== item.altEn) void update(item, { altEn: value });
                          }}
                        />
                        <TextField
                          label={t('altUr')}
                          defaultValue={item.altUr ?? ''}
                          maxLength={200}
                          lang="ur"
                          dir="rtl"
                          onBlur={(event) => {
                            const value = event.target.value.trim() || null;
                            if (value !== item.altUr) void update(item, { altUr: value });
                          }}
                        />
                      </>
                    ) : null}
                  </>
                ) : (
                  <Badge tone="neutral" icon={Scale}>
                    {t(`disclosures.${item.aiDisclosure}`)}
                  </Badge>
                )}
                {editable ? (
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={index === 0}
                      aria-label={t('moveEarlier', { name: item.fileName })}
                      onClick={() => {
                        move(item.id, -1);
                      }}
                    >
                      <ArrowUp aria-hidden className="size-4 rtl:-scale-x-100" />
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={index === media.length - 1}
                      aria-label={t('moveLater', { name: item.fileName })}
                      onClick={() => {
                        move(item.id, 1);
                      }}
                    >
                      <ArrowDown aria-hidden className="size-4" />
                    </Button>
                    {confirming === item.id ? (
                      <>
                        <Button size="sm" variant="danger" onClick={() => void remove(item)}>
                          {t('confirmRemove')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setConfirming(null);
                          }}
                        >
                          {t('cancel')}
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ms-auto"
                        onClick={() => {
                          setConfirming(item.id);
                        }}
                      >
                        <Trash2 aria-hidden className="size-4" />
                        {t('remove')}
                      </Button>
                    )}
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function MediaPreview({ item, cover }: { item: MediaItem; cover: boolean }) {
  const t = useTranslations('catalog.media');
  const locale = useLocale();
  const alt = (locale === 'ur' ? item.altUr : item.altEn) ?? item.altEn ?? '';
  return (
    <div className="velvet relative flex aspect-[4/3] items-center justify-center overflow-hidden">
      {item.status === 'READY' && item.kind === 'IMAGE' && item.urls.medium ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived storage links
        <img
          src={item.urls.medium}
          alt={alt}
          className="h-full w-full object-cover transition-transform duration-500 hover:scale-105"
        />
      ) : item.status === 'READY' && item.kind === 'VIDEO' && item.urls.video ? (
        <video
          src={item.urls.video}
          poster={item.urls.poster ?? undefined}
          controls
          preload="none"
          className="h-full w-full object-cover"
        />
      ) : item.status === 'PROCESSING' ? (
        <LoaderCircle aria-hidden className="text-muted size-8 animate-spin" />
      ) : item.kind === 'VIDEO' ? (
        <Film aria-hidden className="text-muted size-8" />
      ) : (
        <ImagePlus aria-hidden className="text-muted size-8" />
      )}
      {cover && item.status === 'READY' && item.kind === 'IMAGE' ? (
        <span className="absolute start-3 top-3">
          <Badge tone="success" icon={Star}>
            {t('cover')}
          </Badge>
        </span>
      ) : null}
    </div>
  );
}

function StatusLine({ item }: { item: MediaItem }) {
  const t = useTranslations('catalog.media');
  const locale = useLocale();
  if (item.status === 'PROCESSING') {
    return (
      <Badge tone="info" icon={LoaderCircle}>
        {t('processing')}
      </Badge>
    );
  }
  if (item.status === 'REJECTED') {
    return (
      <Alert tone="danger" title={t('rejected')}>
        {t(`reasons.${item.rejectReason ?? 'UNREADABLE'}`)}
      </Alert>
    );
  }
  if (item.status === 'FAILED') {
    return <Alert tone="warning" title={t('failed')} />;
  }
  return (
    <span className="t-small text-muted">
      {item.kind === 'VIDEO' && item.durationMs !== null
        ? t('videoSize', {
            width: formatNumber(item.width ?? 0, locale),
            height: formatNumber(item.height ?? 0, locale),
            seconds: formatNumber(Math.round(item.durationMs / 1000), locale),
          })
        : t('photoSize', {
            width: formatNumber(item.width ?? 0, locale),
            height: formatNumber(item.height ?? 0, locale),
          })}
    </span>
  );
}

function SignalNotice({ item }: { item: MediaItem }) {
  const t = useTranslations('catalog.media');
  const dispute = item.dispute;
  if (dispute && dispute.status !== 'OPEN') {
    return (
      <Alert
        tone={dispute.status === 'UPHELD' ? 'warning' : 'info'}
        title={t(`disputeOutcome.${dispute.status}`)}
      >
        {dispute.status === 'UPHELD' && dispute.corrected
          ? t('correctedTo', { value: t(`disclosures.${dispute.corrected}`) })
          : null}
      </Alert>
    );
  }
  return (
    <Alert tone="warning" title={t('signalTitle')}>
      <p className="flex items-start gap-1.5">
        <ShieldQuestion aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>
          {t('signalBody', { value: t(`disclosures.${item.suggested ?? 'AI_GENERATED'}`) })}
        </span>
      </p>
    </Alert>
  );
}
