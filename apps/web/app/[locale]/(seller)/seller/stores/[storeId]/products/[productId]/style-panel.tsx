'use client';

import {
  COLOUR_FAMILIES,
  EARRING_TYPES,
  HEAVINESS,
  METAL_TONES,
  NECKLACE_LENGTHS,
  OCCASIONS,
  PIECE_TYPES,
  STYLE_FAMILIES,
  type StyleField,
  type StyleProfile,
  type StyleSource,
  type StyleValues,
} from '@zewarhub/contracts';
import { Camera, FileText, Palette, RefreshCw, Sparkles, UserRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Case, Figure, GemChip } from '@/components/ui/content';
import { Alert, Badge, Skeleton, type Tone } from '@/components/ui/feedback';
import { apiRequest } from '@/lib/api-client';
import { cn } from '@/lib/cn';

const POLL_MS = 2000;

const SOURCE: Record<StyleSource, { tone: Tone; icon: typeof Sparkles }> = {
  SELLER: { tone: 'success', icon: UserRound },
  AI: { tone: 'info', icon: Sparkles },
  RULES: { tone: 'neutral', icon: FileText },
  MEASURED: { tone: 'neutral', icon: Camera },
};

/** Each field, its vocabulary, and whether it holds one value or several. */
const FIELDS: { field: StyleField; options: readonly string[]; many: boolean }[] = [
  { field: 'pieceTypes', options: PIECE_TYPES, many: true },
  { field: 'metalTone', options: METAL_TONES, many: false },
  { field: 'styleFamily', options: STYLE_FAMILIES, many: false },
  { field: 'heaviness', options: HEAVINESS, many: false },
  { field: 'necklaceLength', options: NECKLACE_LENGTHS, many: false },
  { field: 'earringType', options: EARRING_TYPES, many: false },
  { field: 'occasions', options: OCCASIONS, many: true },
  { field: 'stoneColours', options: COLOUR_FAMILIES, many: true },
];

const valuesOf = (p: StyleProfile): StyleValues => ({
  pieceTypes: p.pieceTypes,
  metalTone: p.metalTone,
  styleFamily: p.styleFamily,
  heaviness: p.heaviness,
  necklaceLength: p.necklaceLength,
  earringType: p.earringType,
  occasions: p.occasions,
  stoneColours: p.stoneColours,
});

/**
 * How the piece looks, for customers matching an outfit. The draft comes from the seller's details,
 * the photos and the AI; every field says where its value came from. Whatever the seller sets is
 * theirs: later drafts keep it until they hand the field back.
 */
export function StylePanel({
  storeId,
  productId,
  editable,
  published,
}: {
  storeId: string;
  productId: string;
  editable: boolean;
  published: boolean;
}) {
  const t = useTranslations('style');
  const [profile, setProfile] = useState<StyleProfile | null>(null);
  const [values, setValues] = useState<StyleValues | null>(null);
  const [dirty, setDirty] = useState<StyleField[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const save = useApiAction();
  const redraft = useApiAction();
  const base = `/v1/stores/${storeId}/products/${productId}/style-profile`;

  function show(next: StyleProfile) {
    setProfile(next);
    setValues(valuesOf(next));
    setDirty([]);
  }

  useEffect(() => {
    apiRequest<StyleProfile>(base)
      .then(show)
      .catch(() => {
        setLoadFailed(true);
      });
  }, [base]);

  // A draft is on its way once the piece is live or the seller asked for one (a requested draft
  // leaves a row behind, so the version is above zero).
  const waiting = profile?.status === 'PENDING' && (published || profile.version > 0);

  // While a draft is on its way, check back; unsaved choices are never overwritten.
  useEffect(() => {
    if (!waiting || dirty.length > 0) return;
    const timer = setTimeout(() => {
      apiRequest<StyleProfile>(base)
        .then(show)
        .catch(() => undefined);
    }, POLL_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [waiting, dirty, base]);

  if (loadFailed) return <Alert tone="danger" title={t('loadFailed')} />;
  if (!profile || !values) {
    return (
      <Case className="flex flex-col gap-3">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-24 w-full" />
      </Case>
    );
  }

  function choose(field: StyleField, option: string, many: boolean) {
    setValues((current) => {
      if (!current) return current;
      const now = current[field];
      let next: unknown;
      if (many) {
        const list = now as string[];
        next = list.includes(option) ? list.filter((v) => v !== option) : [...list, option];
      } else {
        next = now === option ? null : option;
      }
      return { ...current, [field]: next };
    });
    setDirty((list) => (list.includes(field) ? list : [...list, field]));
  }

  async function submit(body: Record<string, unknown>) {
    if (!profile) return;
    const saved = await save.run(() =>
      apiRequest<StyleProfile>(base, {
        method: 'PUT',
        body: { version: profile.version, ...body },
      }),
    );
    if (saved) show(saved);
  }

  async function again() {
    const queued = await redraft.run(() =>
      apiRequest<StyleProfile>(`${base}/redraft`, { body: {} }),
    );
    if (queued) show(queued);
  }

  const wearsNecklace = values.pieceTypes.some((p) => p === 'NECKLACE' || p === 'CHOKER');
  const wearsEarrings = values.pieceTypes.includes('EARRINGS');
  const visible = FIELDS.filter(
    ({ field }) =>
      (field !== 'necklaceLength' || wearsNecklace) && (field !== 'earringType' || wearsEarrings),
  );
  const conflict = save.error === 'CONFLICT' || redraft.error === 'CONFLICT';

  return (
    <Case gem="jade" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <GemChip icon={Palette} />
          <div>
            <h2 className="t-heading">{t('title')}</h2>
            <p className="t-small text-muted max-w-prose">{t('lead')}</p>
          </div>
        </div>
        {editable && profile.status !== 'NOT_APPLICABLE' ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void again()}
            loading={redraft.pending}
            disabled={waiting}
          >
            <RefreshCw aria-hidden className="size-4" />
            {profile.draftedAt ? t('redraft') : t('draftNow')}
          </Button>
        ) : null}
      </div>

      <div aria-live="polite">
        {waiting ? <p className="text-muted animate-pulse">{t('drafting')}</p> : null}
        {profile.status === 'PENDING' && !waiting ? (
          <p className="text-muted">{t('notYet')}</p>
        ) : null}
        {profile.status === 'FAILED' ? <Alert tone="warning" title={t('failed')} /> : null}
        {conflict ? <Alert tone="warning" title={t('conflict')} /> : null}
        {save.error && !conflict ? <Alert tone="danger" title={t('saveFailed')} /> : null}
      </div>

      {profile.status === 'NOT_APPLICABLE' ? (
        <p className="text-muted">{t('notApplicable')}</p>
      ) : (
        <>
          {profile.measuredColours.length > 0 ? (
            <section className="flex flex-col gap-2" aria-labelledby="measured-colours">
              <h3 id="measured-colours" className="font-medium">
                {t('measuredTitle', { photos: profile.photosMeasured })}
              </h3>
              <ul className="flex flex-wrap gap-3">
                {profile.measuredColours.map((c) => (
                  <li key={c.hex + String(c.share)} className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="ring-rule size-7 rounded-full shadow-inner ring-1 transition-transform hover:scale-110"
                      style={{ backgroundColor: c.hex }}
                    />
                    <span className="t-small">
                      {t(`colour_${c.family}`)}{' '}
                      <Figure className="text-muted">{Math.round(c.share * 100)}%</Figure>
                      {c.metallic ? <span className="text-muted"> · {t('metal')}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="flex flex-col gap-4">
            {visible.map(({ field, options, many }) => {
              const source = dirty.includes(field) ? 'SELLER' : profile.sources[field];
              const confidence = profile.confidence[field];
              const current = values[field];
              const chosen = (option: string) =>
                many ? (current as string[]).includes(option) : current === option;
              const own = profile.sellerFields.includes(field) && !dirty.includes(field);
              return (
                <fieldset key={field} className="flex flex-col gap-2">
                  <legend className="mb-1 flex w-full flex-wrap items-center gap-2">
                    <span className="font-medium">{t(`field_${field}`)}</span>
                    {source ? (
                      <Badge tone={SOURCE[source].tone} icon={SOURCE[source].icon}>
                        {source === 'AI' && confidence !== undefined
                          ? t('sourceAiSure', { percent: Math.round(confidence * 100) })
                          : t(`source_${source}`)}
                      </Badge>
                    ) : (
                      <span className="t-small text-muted">{t('unknown')}</span>
                    )}
                    {own && editable ? (
                      <button
                        type="button"
                        className="t-small text-muted hover:text-ink underline underline-offset-2"
                        onClick={() => void submit({ release: [field] })}
                      >
                        {t('release')}
                      </button>
                    ) : null}
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {options.map((option) => (
                      <button
                        key={option}
                        type="button"
                        disabled={!editable}
                        aria-pressed={chosen(option)}
                        onClick={() => {
                          choose(field, option, many);
                        }}
                        className={cn(
                          't-small min-h-9 rounded-full border px-3 transition-all duration-150',
                          'disabled:cursor-default',
                          chosen(option)
                            ? 'border-accent bg-accent text-on-accent shadow-sm'
                            : 'border-rule bg-surface hover:border-accent hover:-translate-y-px enabled:hover:shadow-sm',
                        )}
                      >
                        {t(`${field}_${option}` as Parameters<typeof t>[0])}
                      </button>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>

          {editable ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                onClick={() =>
                  void submit(Object.fromEntries(dirty.map((field) => [field, values[field]])))
                }
                disabled={dirty.length === 0}
                loading={save.pending}
              >
                {t('save')}
              </Button>
              {dirty.length > 0 ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    show(profile);
                  }}
                >
                  {t('undo')}
                </Button>
              ) : null}
              <p className="t-small text-muted">{t('keepNote')}</p>
            </div>
          ) : null}
        </>
      )}
    </Case>
  );
}
