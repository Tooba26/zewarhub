'use client';

import {
  COLOUR_FAMILIES,
  COLOUR_ROLES,
  DRESS_TYPES,
  METALLIC_WORK,
  NECKLINES,
  OCCASIONS,
  PIECE_SLOTS,
  UNDERTONES,
  WORK_DENSITY,
  type ColourFamily,
  type ColourRole,
  type ConfirmOutfit,
  type MatchPiece,
  type OutfitAnalysis,
  type OutfitMatch,
  type OutfitProfile,
  type OutfitView,
  type PieceSlot,
} from '@zewarhub/contracts';
import {
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Gem,
  PencilLine,
  Sparkles,
  Trash2,
  WandSparkles,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ProductCard } from '@/components/public/product-card';
import { Button, buttonClasses, LinkButton } from '@/components/ui/button';
import { Case, Figure } from '@/components/ui/content';
import { Alert, Badge, EmptyState } from '@/components/ui/feedback';
import { SelectField, TextField } from '@/components/ui/field';
import { rupees } from '@/lib/analytics';
import { paisaToRupees, rupeesToPaisa } from '@/lib/catalog';
import { cn } from '@/lib/cn';
import { formatDate, formatMoney } from '@/lib/format';

/** Choices as buttons that stay pressed. */
export function Chips<T extends string>({
  legend,
  hint,
  options,
  chosen,
  label,
  onToggle,
}: {
  legend: string;
  hint?: string;
  options: readonly T[];
  chosen: readonly T[];
  label: (value: T) => string;
  onToggle: (value: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((value) => {
          const on = chosen.includes(value);
          return (
            <button
              key={value}
              type="button"
              aria-pressed={on}
              onClick={() => {
                onToggle(value);
              }}
              className={cn(
                'hl border-rule inline-flex min-h-11 items-center gap-2 rounded-full border px-4 transition-colors',
                on && 'border-gold bg-gold/10 font-semibold',
              )}
            >
              {on ? <Check aria-hidden className="size-4" /> : null}
              {label(value)}
            </button>
          );
        })}
      </div>
      {hint ? <p className="t-small text-muted">{hint}</p> : null}
    </fieldset>
  );
}

function Pick<T extends string>({
  label,
  value,
  options,
  text,
  none,
  onChange,
}: {
  label: string;
  value: T | null;
  options: readonly T[];
  text: (value: T) => string;
  none: string;
  onChange: (value: T | null) => void;
}) {
  return (
    <SelectField
      label={label}
      value={value ?? ''}
      onChange={(event) => {
        onChange(event.target.value === '' ? null : (event.target.value as T));
      }}
    >
      <option value="">{none}</option>
      {options.map((option) => (
        <option key={option} value={option}>
          {text(option)}
        </option>
      ))}
    </SelectField>
  );
}

type Families = Record<ColourRole, ColourFamily | null>;

/** What was understood, for the customer to correct before anything is matched. */
export function ProfileReview({
  view,
  analysis,
  onConfirm,
  onRemove,
}: {
  view: OutfitView;
  analysis: OutfitAnalysis;
  onConfirm: (profile: ConfirmOutfit) => void;
  onRemove: () => void;
}) {
  const t = useTranslations('match');
  const style = useTranslations('style');
  const locale = useLocale();
  const first: OutfitProfile = view.confirmed ?? analysis.profile;
  const [profile, setProfile] = useState(first);
  const [families, setFamilies] = useState<Families>({
    base: first.colours.base?.family ?? null,
    accent: first.colours.accent?.family ?? null,
    embroidery: first.colours.embroidery?.family ?? null,
    dupatta: first.colours.dupatta?.family ?? null,
  });
  const [answered, setAnswered] = useState<ColourRole[]>([]);
  const [slots, setSlots] = useState<PieceSlot[]>(view.slots);
  const [budget, setBudget] = useState(view.budgetMinor ? paisaToRupees(view.budgetMinor) : '');
  const [badBudget, setBadBudget] = useState(false);
  const none = t('notVisible');
  const colour = (family: ColourFamily) => style(`colour_${family}`);
  /** The colour as it was read, kept only while the customer leaves its name alone. */
  const readHex = (role: ColourRole) => {
    const read = first.colours[role];
    return read && read.family === families[role] ? read.hex : undefined;
  };

  function submit() {
    const budgetMinor = budget.trim() === '' ? 0 : rupeesToPaisa(budget);
    if (budgetMinor === null || (budgetMinor > 0 && budgetMinor < 100)) {
      setBadBudget(true);
      return;
    }
    const chosen = (role: ColourRole) => {
      const family = families[role];
      const hex = readHex(role);
      return family ? { family, ...(hex ? { hex } : {}) } : null;
    };
    onConfirm({
      dressType: profile.dressType,
      colours: {
        base: chosen('base'),
        accent: chosen('accent'),
        embroidery: chosen('embroidery'),
        dupatta: chosen('dupatta'),
      },
      metallicWork: profile.metallicWork,
      workDensity: profile.workDensity,
      neckline: profile.neckline,
      occasion: profile.occasion,
      undertone: profile.undertone ?? null,
      budgetMinor: budgetMinor || null,
      slots,
    });
  }

  const questions = analysis.questions.filter((q) => !answered.includes(q.role));

  return (
    <Case gem="emerald" className="flex flex-col gap-6">
      <div>
        <h2 className="t-heading">{t('reviewTitle')}</h2>
        <p className="text-muted">{t('reviewLead')}</p>
      </div>

      <div className="flex flex-col gap-6 md:flex-row">
        {view.photoUrl ? (
          <div className="flex shrink-0 flex-col gap-2 md:w-56">
            {/* A short-lived signed link, so the image optimiser cannot cache it. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={view.photoUrl}
              alt={t('yourPhoto')}
              className="border-rule aspect-[3/4] w-full rounded-xl border object-cover"
            />
            {analysis.palette.length > 0 ? (
              <div>
                <p className="t-small text-muted mb-1">{t('measured')}</p>
                <ul className="flex gap-1.5" aria-label={t('measured')}>
                  {analysis.palette.slice(0, 5).map((swatch) => (
                    <li
                      key={swatch.hex}
                      title={colour(swatch.family)}
                      className="border-rule size-7 rounded-full border"
                      style={{ backgroundColor: swatch.hex }}
                    >
                      <span className="sr-only">{colour(swatch.family)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {view.photoDeletesAt ? (
              <p className="t-small text-muted">
                {t('photoDeletes', { date: formatDate(new Date(view.photoDeletesAt), locale) })}
              </p>
            ) : (
              <p className="t-small text-muted">{t('photoKept')}</p>
            )}
          </div>
        ) : null}

        <div className="flex flex-1 flex-col gap-5">
          {questions.map((q) => (
            <div key={q.role} role="group" aria-label={t(`role_${q.role}`)}>
              <Alert tone="info" title={t(`role_${q.role}`)}>
                <p>
                  {t(q.kind === 'DESCRIPTION' ? 'questionDescription' : 'questionName', {
                    said: colour(q.said),
                    measured: colour(q.measured.family),
                  })}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {[q.said, q.measured.family].map((family) => (
                    <Button
                      key={family}
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setFamilies((all) => ({ ...all, [q.role]: family }));
                        setAnswered((list) => [...list, q.role]);
                      }}
                    >
                      {colour(family)}
                    </Button>
                  ))}
                </div>
              </Alert>
            </div>
          ))}

          <div className="grid gap-4 sm:grid-cols-2">
            <Pick
              label={t('field_dressType')}
              value={profile.dressType}
              options={DRESS_TYPES}
              text={(v) => t(`dressType_${v}`)}
              none={none}
              onChange={(dressType) => {
                setProfile({ ...profile, dressType });
              }}
            />
            <Pick
              label={t('field_occasion')}
              value={profile.occasion}
              options={OCCASIONS}
              text={(v) => style(`occasions_${v}`)}
              none={none}
              onChange={(occasion) => {
                setProfile({ ...profile, occasion });
              }}
            />
            {COLOUR_ROLES.map((role) => (
              <div key={role} className="flex items-end gap-2">
                <span
                  aria-hidden
                  className="border-rule mb-1.5 size-8 shrink-0 rounded-full border"
                  style={{ backgroundColor: readHex(role) ?? 'transparent' }}
                />
                <div className="flex-1">
                  <Pick
                    label={t(`role_${role}`)}
                    value={families[role]}
                    options={COLOUR_FAMILIES}
                    text={colour}
                    none={none}
                    onChange={(family) => {
                      setFamilies({ ...families, [role]: family });
                    }}
                  />
                </div>
              </div>
            ))}
            <Pick
              label={t('field_metallicWork')}
              value={profile.metallicWork}
              options={METALLIC_WORK}
              text={(v) => t(`metallicWork_${v}`)}
              none={none}
              onChange={(metallicWork) => {
                setProfile({ ...profile, metallicWork });
              }}
            />
            <Pick
              label={t('field_workDensity')}
              value={profile.workDensity}
              options={WORK_DENSITY}
              text={(v) => t(`workDensity_${v}`)}
              none={none}
              onChange={(workDensity) => {
                setProfile({ ...profile, workDensity });
              }}
            />
            <Pick
              label={t('field_neckline')}
              value={profile.neckline}
              options={NECKLINES}
              text={(v) => t(`neckline_${v}`)}
              none={none}
              onChange={(neckline) => {
                setProfile({ ...profile, neckline });
              }}
            />
            <TextField
              label={t('budget')}
              hint={t('budgetHint')}
              inputMode="numeric"
              dir="ltr"
              value={budget}
              error={badBudget ? t('budgetInvalid') : undefined}
              onChange={(event) => {
                setBudget(event.target.value);
                setBadBudget(false);
              }}
            />
          </div>
          <Chips
            legend={t('undertone')}
            hint={t('undertoneHint')}
            options={UNDERTONES}
            chosen={profile.undertone ? [profile.undertone] : []}
            label={(value) => t(`undertone_${value}`)}
            onToggle={(value) => {
              setProfile({ ...profile, undertone: profile.undertone === value ? null : value });
            }}
          />
          <Chips
            legend={t('slots')}
            hint={t('slotsHint')}
            options={PIECE_SLOTS}
            chosen={slots}
            label={(value) => t(`slot_${value}`)}
            onToggle={(value) => {
              setSlots(
                slots.includes(value) ? slots.filter((s) => s !== value) : [...slots, value],
              );
            }}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <Button onClick={submit}>
          <Sparkles aria-hidden className="size-4" />
          {t('confirm')}
        </Button>
        <Button variant="ghost" onClick={onRemove}>
          <Trash2 aria-hidden className="size-4" />
          {t('remove')}
        </Button>
      </div>
    </Case>
  );
}

function Piece({ piece }: { piece: MatchPiece }) {
  const t = useTranslations('match');
  const style = useTranslations('style');
  const front = useTranslations('storefront');
  const tryOn = useTranslations('tryOn');
  const locale = useLocale();
  return (
    <li className="flex flex-col gap-2">
      <ProductCard
        storeId={piece.storeId}
        // Today's price among options in stock, not the lowest price the piece has ever had.
        product={{ ...piece.product, fromPriceMinor: piece.priceMinor }}
        locale={locale}
        fromLabel={front('from')}
      />
      <p className="t-small text-muted truncate px-1">{piece.storeName}</p>
      <div className="flex flex-wrap gap-1 px-1">
        {piece.slots.map((slot) => (
          <Badge key={slot} tone="neutral">
            {t(`slot_${slot}`)}
          </Badge>
        ))}
      </div>
      {piece.tryOn ? (
        // A full page load: the try-on page has its own camera and model permissions.
        <a
          href={`/${locale}/try-on?items=${piece.storeId}:${piece.productId}`}
          className={cn(buttonClasses('ghost', 'sm'), 'self-start')}
        >
          <WandSparkles aria-hidden className="size-4" />
          {tryOn('tryThis')}
        </a>
      ) : null}
      {piece.text ? <p className="t-small px-1">{piece.text}</p> : null}
      <ul className="t-small text-muted flex list-disc flex-col gap-0.5 ps-5">
        {piece.reasons.map((reason) => (
          <li key={`${reason.code}${reason.colour ?? ''}`}>
            {t(`reason_${reason.code}`, {
              colour: reason.colour ? style(`colour_${reason.colour}`) : '',
            })}
          </li>
        ))}
      </ul>
    </li>
  );
}

/** The matched looks and pieces: all in stock, at today's prices. */
export function Results({
  view,
  match,
  signedIn,
  save,
  onChange,
  onRemove,
}: {
  view: OutfitView;
  match: OutfitMatch;
  signedIn: boolean;
  save: (look: number, name: string) => Promise<void>;
  onChange: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations('match');
  const tryOn = useTranslations('tryOn');
  const locale = useLocale();
  const [saved, setSaved] = useState<number[]>([]);
  const [saving, setSaving] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const empty = match.looks.length === 0 && match.singles.length === 0;

  async function keep(index: number, position: number) {
    setSaving(index);
    setFailed(false);
    try {
      await save(index, t('savedName', { n: position }));
      setSaved((list) => [...list, index]);
    } catch {
      setFailed(true);
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="t-heading">{t('resultsTitle')}</h2>
          <p className="text-muted">{t('resultsLead')}</p>
          {match.usedAi ? null : <p className="t-small text-muted">{t('rulesOnly')}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={onChange}>
            <PencilLine aria-hidden className="size-4" />
            {t('change')}
          </Button>
          <Button variant="ghost" size="sm" onClick={onRemove}>
            <Trash2 aria-hidden className="size-4" />
            {t('remove')}
          </Button>
        </div>
      </div>

      {failed ? (
        <div role="alert">
          <Alert tone="danger" title={t('saveFailed')} />
        </div>
      ) : null}

      {empty ? <EmptyState icon={Gem} title={t('emptyTitle')} body={t('emptyBody')} /> : null}

      {match.looks.map((look, position) => (
        <Case key={look.index} gem={position % 2 === 0 ? 'gold' : 'rose'} sheen>
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="t-heading">{t('lookTitle', { n: position + 1 })}</h3>
                {look.text ? <p className="text-muted max-w-2xl">{look.text}</p> : null}
              </div>
              <p>
                {t('lookTotal')}{' '}
                <Figure className="font-semibold">
                  {formatMoney(rupees(look.totalMinor), locale)}
                </Figure>
              </p>
            </div>
            <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
              {look.pieces.map((piece) => (
                <Piece key={piece.productId} piece={piece} />
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              {look.pieces.some((piece) => piece.tryOn) ? (
                <a
                  href={`/${locale}/try-on?items=${look.pieces
                    .filter((piece) => piece.tryOn)
                    .map((piece) => `${piece.storeId}:${piece.productId}`)
                    .join(',')}`}
                  className={buttonClasses('primary')}
                >
                  <WandSparkles aria-hidden className="size-4" />
                  {tryOn('tryLook')}
                </a>
              ) : null}
              {saved.includes(look.index) ? (
                <>
                  <p role="status" className="flex items-center gap-2 font-medium">
                    <BookmarkCheck aria-hidden className="text-gold-text size-5" />
                    {t('saved')}
                  </p>
                  <LinkButton href="/account/looks" variant="secondary" size="sm">
                    {t('viewLooks')}
                  </LinkButton>
                </>
              ) : signedIn ? (
                <Button
                  variant="secondary"
                  loading={saving === look.index}
                  onClick={() => void keep(look.index, position + 1)}
                >
                  <BookmarkPlus aria-hidden className="size-4" />
                  {t('saveLook')}
                </Button>
              ) : (
                <LinkButton
                  href={{ pathname: '/sign-in', query: { next: `/${locale}/match` } }}
                  variant="secondary"
                >
                  <BookmarkPlus aria-hidden className="size-4" />
                  {t('signInToSave')}
                </LinkButton>
              )}
            </div>
          </div>
        </Case>
      ))}

      {match.singles.length > 0 ? (
        <section className="flex flex-col gap-3" aria-labelledby="singles-title">
          <h3 id="singles-title" className="t-heading">
            {match.looks.length > 0 ? t('singlesTitle') : t('singlesOnlyTitle')}
          </h3>
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {match.singles.map((piece) => (
              <Piece key={piece.productId} piece={piece} />
            ))}
          </ul>
        </section>
      ) : null}

      {view.photoDeletesAt ? (
        <p className="t-small text-muted">
          {t('photoDeletes', { date: formatDate(new Date(view.photoDeletesAt), locale) })}
        </p>
      ) : null}
    </div>
  );
}
