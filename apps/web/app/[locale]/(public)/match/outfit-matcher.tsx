'use client';

import {
  OCCASIONS,
  OUTFIT_DESCRIPTION_MAX,
  OUTFIT_KEY_HEADER,
  OUTFIT_PHOTO_MAX_BYTES,
  OUTFIT_PHOTO_MAX_SIDE,
  OUTFIT_PHOTO_TYPES,
  PIECE_SLOTS,
  type ConfirmOutfit,
  type ErrorCode,
  type Occasion,
  type OutfitTicket,
  type OutfitView,
  type PieceSlot,
} from '@zewarhub/contracts';
import { Camera, ImageOff, Sparkles } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { MOCK_TOKEN, Turnstile } from '@/components/ui/captcha';
import { ClientForm } from '@/components/ui/client-form';
import { Case } from '@/components/ui/content';
import { Alert } from '@/components/ui/feedback';
import { Checkbox, TextareaField, TextField } from '@/components/ui/field';
import { ApiError, apiRequest } from '@/lib/api-client';
import { rupeesToPaisa } from '@/lib/catalog';
import { sendToStorage } from '@/lib/upload';
import { Chips, ProfileReview, Results } from './outfit-parts';

/** Where this browser remembers its outfit, so a reload or a sign-in comes back to it. */
const STORE_KEY = 'zewar.outfit';
const POLL_MS = 1200;

interface Held {
  id: string;
  key: string | null;
}

function readHeld(): Held | null {
  try {
    const held = JSON.parse(window.localStorage.getItem(STORE_KEY) ?? 'null') as Held | null;
    return held && typeof held.id === 'string' ? held : null;
  } catch {
    return null;
  }
}

function writeHeld(held: Held | null) {
  try {
    if (held) window.localStorage.setItem(STORE_KEY, JSON.stringify(held));
    else window.localStorage.removeItem(STORE_KEY);
  } catch {
    // Private browsing without storage: the outfit still works until the page is closed.
  }
}

/**
 * Shrinks a photo in the browser before it is sent: a smaller upload, and nothing of the camera's
 * location or other details leaves the device.
 */
async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, OUTFIT_PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 0.9);
  });
  if (!blob) throw new Error('Could not prepare the photo');
  return new File([blob], 'outfit.jpg', { type: 'image/jpeg' });
}

const settled = (view: OutfitView) =>
  view.status !== 'AWAITING_UPLOAD' && view.status !== 'ANALYSING' && view.status !== 'MATCHING';

export function OutfitMatcher({
  signedIn,
  siteKey,
}: {
  signedIn: boolean;
  siteKey: string | null;
}) {
  const t = useTranslations('match');
  const style = useTranslations('style');
  const locale = useLocale();

  const [held, setHeld] = useState<Held | null>(null);
  const [view, setView] = useState<OutfitView | null>(null);
  const [busy, setBusy] = useState<'uploading' | 'analysing' | 'matching' | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [editing, setEditing] = useState(false);

  const [photo, setPhoto] = useState<File | null>(null);
  const [description, setDescription] = useState('');
  const [occasion, setOccasion] = useState<Occasion | null>(null);
  const [budget, setBudget] = useState('');
  const [slots, setSlots] = useState<PieceSlot[]>([]);
  const [token, setToken] = useState('');
  const [problems, setProblems] = useState<{ need?: boolean; budget?: boolean; captcha?: boolean }>(
    {},
  );
  const alive = useRef(true);
  const picker = useRef<HTMLInputElement>(null);

  const call = useCallback(
    <T,>(owner: Held, path: string, init: Parameters<typeof apiRequest>[1] = {}) =>
      apiRequest<T>(`/v1/outfits/${owner.id}${path}`, {
        ...init,
        ...(owner.key ? { headers: { [OUTFIT_KEY_HEADER]: owner.key } } : {}),
      }),
    [],
  );

  const forget = useCallback(() => {
    writeHeld(null);
    setHeld(null);
    setView(null);
    setEditing(false);
    setBusy(null);
  }, []);

  /** True once the visitor has left the page, so nothing more is shown. */
  const gone = useCallback(() => !alive.current, []);

  /** Asks until the outfit has been read or matched. */
  const watch = useCallback(
    async (owner: Held) => {
      try {
        for (;;) {
          const next = await call<OutfitView>(owner, '');
          if (gone()) return;
          setView(next);
          if (settled(next)) break;
          setBusy(next.status === 'MATCHING' ? 'matching' : 'analysing');
          await new Promise((resolve) => setTimeout(resolve, POLL_MS));
          if (gone()) return;
        }
        setBusy(null);
      } catch (caught) {
        if (gone()) return;
        // Gone, or never this browser's: start again.
        if (caught instanceof ApiError && caught.problem.status === 404) forget();
        else {
          setBusy(null);
          setError(caught instanceof ApiError ? caught.code : 'DEPENDENCY_UNAVAILABLE');
        }
      }
    },
    [call, forget, gone],
  );

  useEffect(() => {
    alive.current = true;
    const found = readHeld();
    if (found) {
      // After the first paint, so the server and the browser render the same page.
      queueMicrotask(() => {
        setHeld(found);
        setBusy('analysing');
        void watch(found);
      });
    }
    return () => {
      alive.current = false;
    };
  }, [watch]);

  async function start(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const budgetMinor = budget.trim() === '' ? 0 : rupeesToPaisa(budget);
    const found = {
      ...(photo || description.trim().length >= 10 ? {} : { need: true }),
      ...(budgetMinor === null || (budgetMinor > 0 && budgetMinor < 100) ? { budget: true } : {}),
      ...(signedIn || token ? {} : { captcha: true }),
    };
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setError(null);
    setBusy(photo ? 'uploading' : 'analysing');
    try {
      const file = photo ? await shrink(photo) : null;
      const ticket = await apiRequest<OutfitTicket>('/v1/outfits', {
        body: {
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(file ? { photo: { contentType: 'image/jpeg', sizeBytes: file.size } } : {}),
          ...(occasion ? { occasion } : {}),
          ...(budgetMinor ? { budgetMinor } : {}),
          slots,
          locale: locale === 'ur' ? 'ur' : 'en',
          ...(signedIn ? {} : { captcha: token }),
        },
      });
      const owner = { id: ticket.id, key: ticket.key };
      writeHeld(owner);
      setHeld(owner);
      if (file && ticket.upload) {
        await sendToStorage(ticket.upload, file, () => undefined);
        await call(owner, '/photo', { method: 'POST' });
      }
      setBusy('analysing');
      setPhoto(null);
      await watch(owner);
    } catch (caught) {
      setBusy(null);
      // A CAPTCHA answer works once.
      setToken('');
      setError(caught instanceof ApiError ? caught.code : 'DEPENDENCY_UNAVAILABLE');
    }
  }

  async function confirm(profile: ConfirmOutfit) {
    if (!held) return;
    setError(null);
    setBusy('matching');
    try {
      await call(held, '/profile', { method: 'PUT', body: profile });
      setEditing(false);
      await watch(held);
    } catch (caught) {
      setBusy(null);
      setError(caught instanceof ApiError ? caught.code : 'DEPENDENCY_UNAVAILABLE');
    }
  }

  async function remove() {
    if (!held) return;
    try {
      await call(held, '', { method: 'DELETE' });
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.problem.status === 404)) {
        setError(caught instanceof ApiError ? caught.code : 'DEPENDENCY_UNAVAILABLE');
        return;
      }
    }
    forget();
  }

  const failure =
    error === 'AI_LIMIT_REACHED' ? (
      <div role="alert">
        <Alert tone="warning" title={t('limit')} />
      </div>
    ) : error === 'CAPTCHA_FAILED' ? (
      <div role="alert">
        <Alert tone="danger" title={t('captchaFailed')} />
      </div>
    ) : (
      <FormError code={error} />
    );

  if (busy) {
    return (
      <Case gem="gold" sheen className="flex flex-col items-center gap-4 p-10 text-center">
        <Sparkles aria-hidden className="text-gold-text spinner size-8" />
        <p role="status" className="t-heading">
          {t(busy)}
        </p>
        <p className="text-muted max-w-md">{t('busyNote')}</p>
      </Case>
    );
  }

  if (view && held && view.status === 'MATCHED' && view.match && !editing) {
    return (
      <div className="flex flex-col gap-6">
        {failure}
        <Results
          view={view}
          match={view.match}
          signedIn={signedIn}
          save={(look, name) =>
            call<{ id: string }>(held, '/looks', { body: { look, name } }).then(() => undefined)
          }
          onChange={() => {
            setEditing(true);
          }}
          onRemove={() => void remove()}
        />
      </div>
    );
  }

  if (view && held && view.analysis && (view.status === 'READY' || view.status === 'MATCHED')) {
    return (
      <div className="flex flex-col gap-6">
        {failure}
        {view.match?.status === 'FAILED' ? (
          <div role="alert">
            <Alert tone="danger" title={t('matchFailed')} />
          </div>
        ) : null}
        <ProfileReview
          view={view}
          analysis={view.analysis}
          onConfirm={(profile) => void confirm(profile)}
          onRemove={() => void remove()}
        />
      </div>
    );
  }

  return (
    <Case gem="rose" className="flex flex-col gap-5">
      {view?.status === 'NEEDS_RETAKE' && view.retakeReason ? (
        <div role="alert">
          <Alert tone="warning" title={t('retakeTitle')}>
            {t(`retake_${view.retakeReason}`)}
          </Alert>
        </div>
      ) : null}
      {view?.status === 'FAILED' ? (
        <div role="alert">
          <Alert tone="danger" title={t('failedTitle')}>
            {t('failedBody')}
          </Alert>
        </div>
      ) : null}
      <ClientForm noValidate onSubmit={start} className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <p className="font-medium">{t('photo')}</p>
          <input
            ref={picker}
            type="file"
            accept={OUTFIT_PHOTO_TYPES.join(',')}
            aria-label={t('photo')}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              // Anything the browser can't shrink below the limit is refused here, not later.
              setPhoto(file && file.size <= OUTFIT_PHOTO_MAX_BYTES * 4 ? file : null);
              setProblems(({ need: _, ...rest }) => rest);
            }}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => picker.current?.click()}>
              <Camera aria-hidden className="size-4" />
              {photo ? t('changePhoto') : t('choosePhoto')}
            </Button>
            {photo ? (
              <>
                <span className="t-small">{t('photoChosen', { name: photo.name })}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPhoto(null);
                    if (picker.current) picker.current.value = '';
                  }}
                >
                  <ImageOff aria-hidden className="size-4" />
                  {t('removePhoto')}
                </Button>
              </>
            ) : null}
          </div>
          <p className="t-small text-muted">{t('photoHint')}</p>
        </div>
        <TextareaField
          label={t('description')}
          hint={t('descriptionHint')}
          name="description"
          rows={3}
          maxLength={OUTFIT_DESCRIPTION_MAX}
          value={description}
          error={problems.need ? t('needOne') : undefined}
          onChange={(event) => {
            setDescription(event.target.value);
            setProblems(({ need: _, ...rest }) => rest);
          }}
        />
        <Chips
          legend={t('occasion')}
          options={OCCASIONS}
          chosen={occasion ? [occasion] : []}
          label={(value) => style(`occasions_${value}`)}
          onToggle={(value) => {
            setOccasion(occasion === value ? null : value);
          }}
        />
        <Chips
          legend={t('slots')}
          hint={t('slotsHint')}
          options={PIECE_SLOTS}
          chosen={slots}
          label={(value) => t(`slot_${value}`)}
          onToggle={(value) => {
            setSlots(slots.includes(value) ? slots.filter((s) => s !== value) : [...slots, value]);
          }}
        />
        <TextField
          label={t('budget')}
          hint={t('budgetHint')}
          name="budget"
          inputMode="numeric"
          dir="ltr"
          className="max-w-xs"
          value={budget}
          error={problems.budget ? t('budgetInvalid') : undefined}
          onChange={(event) => {
            setBudget(event.target.value);
            setProblems(({ budget: _, ...rest }) => rest);
          }}
        />
        {signedIn ? null : (
          <div>
            {siteKey ? (
              <Turnstile siteKey={siteKey} onToken={setToken} />
            ) : (
              <Checkbox
                label={t('mockCaptcha')}
                name="captcha"
                checked={token === MOCK_TOKEN}
                aria-invalid={problems.captcha ? true : undefined}
                onChange={(event) => {
                  setToken(event.target.checked ? MOCK_TOKEN : '');
                  setProblems(({ captcha: _, ...rest }) => rest);
                }}
              />
            )}
            {problems.captcha ? (
              <p className="t-small text-danger">{t('captchaRequired')}</p>
            ) : null}
          </div>
        )}
        {failure}
        <p className="t-small text-muted">{t('privacy')}</p>
        <div>
          <Button type="submit">
            <Sparkles aria-hidden className="size-4" />
            {t('start')}
          </Button>
        </div>
      </ClientForm>
    </Case>
  );
}
