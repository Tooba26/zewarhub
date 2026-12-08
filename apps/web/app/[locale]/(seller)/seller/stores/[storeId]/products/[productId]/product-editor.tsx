'use client';

import {
  JEWELLERY_CATEGORY_SLUGS,
  type Category,
  type Collection,
  type FieldError,
  type MediaItem,
  type Product,
  type ProductAction,
  type PublishCheckKey,
  type StockMovement,
} from '@zewarhub/contracts';
import {
  Boxes,
  Check,
  CircleAlert,
  CircleCheck,
  Circle,
  CloudCheck,
  Gem as GemIcon,
  Images,
  LoaderCircle,
  Rocket,
  Ruler,
  Tag,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { Button } from '@/components/ui/button';
import { Case, GemChip, type Gem } from '@/components/ui/content';
import { Alert, Badge } from '@/components/ui/feedback';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiError, apiRequest } from '@/lib/api-client';
import { paisaToRupees, PRODUCT_STATUS_STYLE } from '@/lib/catalog';
import { cn } from '@/lib/cn';
import {
  formFromProduct,
  STEPS,
  toUpdate,
  type FormErrors,
  type ProductForm,
  type Step,
} from '@/lib/product-form';
import { MediaPanel } from './media-panel';
import { BasicsSection, DetailsSection, VariantsSection } from './product-sections';
import { StockPanel } from './stock-panel';
import { SuggestPanel } from './suggest-panel';
import { PricingPanel } from './pricing-panel';
import { StylePanel } from './style-panel';
import { TryOnPanel } from './try-on-panel';
import { VerificationsPanel } from './verifications-panel';

const STEP_ICONS: Record<Step, LucideIcon> = {
  basics: Tag,
  media: Images,
  details: GemIcon,
  variants: Ruler,
  stock: Boxes,
  publish: Rocket,
};

const STEP_GEMS: Record<Step, Gem> = {
  basics: 'emerald',
  media: 'ruby',
  details: 'gold',
  variants: 'jade',
  stock: 'rose',
  publish: 'emerald',
};

/** Where each publish check is fixed. */
const CHECK_STEP: Record<PublishCheckKey, Step | null> = {
  STORE_APPROVED: null,
  TITLE: 'basics',
  DESCRIPTION: 'basics',
  CATEGORY: 'basics',
  VARIANTS: 'variants',
  DETAILS: 'details',
  IMAGES: 'media',
  AI_DISCLOSURE: 'media',
};

type SaveState = 'saved' | 'pending' | 'saving' | 'invalid' | 'error' | 'conflict' | 'blocked';

const SAVE_DELAY_MS = 900;

export function ProductEditor({
  storeId,
  initial,
  categories,
  collections: initialCollections,
  history: initialHistory,
  canEdit,
  canStock,
  initialStep,
}: {
  storeId: string;
  initial: Product;
  categories: Category[];
  collections: Collection[];
  history: StockMovement[];
  canEdit: boolean;
  canStock: boolean;
  initialStep: Step;
}) {
  const t = useTranslations('catalog');
  const locale = useLocale();
  const router = useRouter();
  const [product, setProduct] = useState(initial);
  const [form, setForm] = useState<ProductForm>(() => formFromProduct(initial));
  const [collections, setCollections] = useState(initialCollections);
  const [history, setHistory] = useState(initialHistory);
  const [step, setStep] = useState<Step>(initialStep);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverErrors, setServerErrors] = useState<FieldError[]>([]);
  const [acting, setActing] = useState<ProductAction | 'delete' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const version = useRef(initial.version);
  const changes = useRef(0);
  const inFlight = useRef(false);

  const editable = canEdit && product.status !== 'ARCHIVED';
  // Jewellery has a style profile; other handmade art does not.
  const categorySlug = categories.find((c) => c.id === product.categoryId)?.slug;
  const hasStyle =
    product.productType !== 'HANDMADE_ART' ||
    (JEWELLERY_CATEGORY_SLUGS as readonly (string | undefined)[]).includes(categorySlug);

  /** Every edit goes through here, so the save indicator shows unsaved work straight away. */
  const edit: Dispatch<SetStateAction<ProductForm>> = useCallback(
    (update) => {
      setForm(update);
      if (editable) setSaveState('pending');
    },
    [editable],
  );
  const index = STEPS.indexOf(step);

  const save = useCallback(async () => {
    if (inFlight.current) return;
    const { update, errors: found } = toUpdate(form, {
      productType: product.productType,
      version: version.current,
    });
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setSaveState('invalid');
      return;
    }
    inFlight.current = true;
    const startedAt = changes.current;
    setSaveState('saving');
    try {
      const saved = await apiRequest<Product>(`/v1/stores/${storeId}/products/${product.id}`, {
        method: 'PATCH',
        body: update,
      });
      version.current = saved.version;
      setProduct(saved);
      setServerErrors([]);
      // New variants now have IDs. Attach them without disturbing anything typed meanwhile.
      // Returning the same form when nothing changed keeps this from starting another save.
      setForm((current) => {
        if (current.variants.every((v) => v.id)) return current;
        return {
          ...current,
          variants: current.variants.map((v, i) => {
            const id = saved.variants[i]?.id;
            return v.id || !id ? v : { ...v, id };
          }),
        };
      });
      setSaveState(changes.current === startedAt ? 'saved' : 'pending');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CONFLICT' && error.problem.status === 409) {
        setServerErrors(error.problem.errors ?? []);
        setSaveState(error.problem.errors?.length ? 'error' : 'conflict');
      } else if (error instanceof ApiError && error.code === 'PUBLISH_BLOCKED') {
        setServerErrors(error.problem.errors ?? []);
        setSaveState('blocked');
      } else if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
        setServerErrors(error.problem.errors ?? []);
        setSaveState('error');
      } else {
        setSaveState('error');
      }
    } finally {
      inFlight.current = false;
    }
  }, [form, product.id, product.productType, storeId]);

  // Save shortly after typing stops. A save that was running when more was typed runs again.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (!editable) return;
    changes.current += 1;
    const timer = setTimeout(() => {
      void save();
    }, SAVE_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [form, editable, save]);

  useEffect(() => {
    if (saveState === 'pending' && !inFlight.current) {
      const timer = setTimeout(() => {
        void save();
      }, SAVE_DELAY_MS);
      return () => {
        clearTimeout(timer);
      };
    }
    return undefined;
  }, [saveState, save]);

  /** Media changes do not touch the product's version, but they change its publish checks. */
  const mediaChanged = useCallback(
    (media: MediaItem[]) => {
      setProduct((current) => ({ ...current, media }));
      void apiRequest<Product>(`/v1/stores/${storeId}/products/${product.id}`)
        .then((fresh) => {
          setProduct((current) => ({ ...current, media: fresh.media, checks: fresh.checks }));
        })
        .catch(() => undefined);
    },
    [storeId, product.id],
  );

  function goTo(next: Step) {
    setStep(next);
    requestAnimationFrame(() => heading.current?.focus());
  }

  async function act(action: ProductAction | 'delete') {
    setActing(action);
    setActionError(null);
    try {
      if (action === 'delete') {
        await apiRequest(`/v1/stores/${storeId}/products/${product.id}`, { method: 'DELETE' });
        router.push(`/seller/stores/${storeId}/products`);
        return;
      }
      const next = await apiRequest<Product>(
        `/v1/stores/${storeId}/products/${product.id}/${action}`,
        { body: { version: version.current } },
      );
      version.current = next.version;
      setProduct(next);
      router.refresh();
    } catch (error) {
      setActionError(error instanceof ApiError ? error.code : 'DEPENDENCY_UNAVAILABLE');
    } finally {
      setActing(null);
    }
  }

  const failing = product.checks.filter((c) => !c.ok);
  const status = PRODUCT_STATUS_STYLE[product.status];
  const stepDone: Record<Step, boolean> = {
    basics: !failing.some((c) => CHECK_STEP[c.key] === 'basics'),
    media: !failing.some((c) => CHECK_STEP[c.key] === 'media'),
    details: !failing.some((c) => c.key === 'DETAILS'),
    variants: !failing.some((c) => c.key === 'VARIANTS'),
    stock: product.variants.some((v) => v.stock.onHand > 0),
    publish: product.status === 'PUBLISHED',
  };
  const title = locale === 'ur' && product.titleUr ? product.titleUr : product.titleEn;
  const StepIcon = STEP_ICONS[step];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/seller/stores/${storeId}/products`}
            className="link t-small hl rounded-md px-1"
          >
            {t('backToProducts')}
          </Link>
          <h1 className="t-title break-words">{title}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Badge tone={status.tone} icon={status.icon}>
              {t(`statuses.${product.status}`)}
            </Badge>
            <span className="t-small text-muted">{t(`types.${product.productType}`)}</span>
          </div>
        </div>
        <SaveIndicator state={editable ? saveState : null} onRetry={() => void save()} />
      </div>

      {saveState === 'conflict' ? (
        <Alert tone="warning" title={t('conflictTitle')}>
          <p>{t('conflictBody')}</p>
          <Button
            size="sm"
            variant="secondary"
            className="mt-2"
            onClick={() => {
              window.location.reload();
            }}
          >
            {t('reload')}
          </Button>
        </Alert>
      ) : null}
      {saveState === 'blocked' ? (
        <Alert tone="warning" title={t('liveIncompleteTitle')}>
          {t('liveIncompleteBody', {
            items: serverErrors
              .map((e) => t(`checks.${e.path as PublishCheckKey}`))
              .join(locale === 'ur' ? '، ' : ', '),
          })}
        </Alert>
      ) : null}
      {product.status === 'ARCHIVED' ? (
        <Alert tone="info" title={t('archivedTitle')}>
          {t('archivedBody')}
        </Alert>
      ) : null}
      {!canEdit ? <Alert tone="info" title={t('readOnly')} /> : null}

      <ol className="grid grid-cols-3 gap-1.5 sm:grid-cols-6" aria-label={t('stepsLabel')}>
        {STEPS.map((key, position) => {
          const Icon = STEP_ICONS[key];
          return (
            <li key={key} className="min-w-0">
              <button
                type="button"
                aria-current={key === step ? 'step' : undefined}
                onClick={() => {
                  goTo(key);
                }}
                className="hl flex w-full flex-col items-start gap-1.5 p-1.5 text-start"
              >
                <span
                  aria-hidden
                  className={cn(
                    'h-1 w-full rounded-full transition-colors duration-300',
                    position <= index ? 'bg-accent' : 'bg-rule',
                  )}
                />
                <span
                  className={cn(
                    't-small flex max-w-full items-center gap-1',
                    key === step ? 'text-ink font-semibold' : 'text-muted',
                  )}
                >
                  {stepDone[key] ? (
                    <Check aria-hidden className="text-success size-3.5 shrink-0" />
                  ) : (
                    <Icon aria-hidden className="size-3.5 shrink-0" />
                  )}
                  <span className="break-words">{t(`steps.${key}`)}</span>
                  {stepDone[key] ? <span className="sr-only">{t('stepDone')}</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <Case gem={STEP_GEMS[step]} className="flex flex-col gap-5">
        <div className="flex items-start gap-3">
          <GemChip icon={StepIcon} />
          <div>
            <h2 ref={heading} tabIndex={-1} className="t-heading">
              {t(`stepTitles.${step}`)}
            </h2>
            <p className="t-small text-muted">{t(`stepLeads.${step}`)}</p>
          </div>
        </div>

        <fieldset disabled={!editable} className="contents">
          {step === 'basics' && editable ? (
            <SuggestPanel
              storeId={storeId}
              productId={product.id}
              onUse={(field, value) => {
                edit((current) => ({ ...current, [field]: value }));
              }}
            />
          ) : null}
          {step === 'basics' ? (
            <BasicsSection
              form={form}
              setForm={edit}
              errors={errors}
              productType={product.productType}
              categories={categories}
              collections={collections}
              storeId={storeId}
              onCollectionCreated={(created) => {
                setCollections((current) => [...current, created]);
                edit((current) => ({
                  ...current,
                  collectionIds: [...current.collectionIds, created.id],
                }));
              }}
            />
          ) : null}
          {step === 'details' ? (
            <DetailsSection
              form={form}
              setForm={edit}
              errors={errors}
              productType={product.productType}
            />
          ) : null}
          {step === 'details' ? (
            <VerificationsPanel storeId={storeId} productId={product.id} editable={editable} />
          ) : null}
          {step === 'details' && hasStyle ? (
            <StylePanel
              storeId={storeId}
              productId={product.id}
              editable={editable}
              published={product.status === 'PUBLISHED'}
            />
          ) : null}
          {step === 'variants' ? (
            <VariantsSection
              form={form}
              setForm={edit}
              errors={errors}
              serverErrors={serverErrors}
              productType={product.productType}
              variants={product.variants}
            />
          ) : null}
          {step === 'variants' &&
          product.productType === 'FINE_JEWELLERY' &&
          product.variants.length > 0 ? (
            <PricingPanel
              storeId={storeId}
              productId={product.id}
              editable={editable}
              labels={Object.fromEntries(
                product.variants.map((v, i) => [
                  v.id,
                  [v.label, v.sku].filter(Boolean).join(' · ') || t('variantNumber', { n: i + 1 }),
                ]),
              )}
              onPriced={(variantId, priceMinor) => {
                edit((current) => ({
                  ...current,
                  variants: current.variants.map((v) =>
                    v.id === variantId ? { ...v, price: paisaToRupees(priceMinor) } : v,
                  ),
                }));
              }}
            />
          ) : null}
        </fieldset>
        {step === 'media' ? (
          <MediaPanel
            storeId={storeId}
            productId={product.id}
            initial={product.media}
            editable={editable}
            onChange={mediaChanged}
          />
        ) : null}
        {step === 'media' && hasStyle ? (
          <TryOnPanel storeId={storeId} productId={product.id} editable={editable} />
        ) : null}
        {step === 'stock' ? (
          <StockPanel
            storeId={storeId}
            product={product}
            history={history}
            canStock={canStock}
            onChange={(variantId, stock, movement) => {
              setProduct((current) => ({
                ...current,
                variants: current.variants.map((v) =>
                  v.id === variantId ? { ...v, stock, hasHistory: v.hasHistory || !!movement } : v,
                ),
              }));
              if (movement) setHistory((current) => [movement, ...current]);
            }}
          />
        ) : null}
        {step === 'publish' ? (
          <div className="flex flex-col gap-5">
            <ul className="flex flex-col gap-2">
              {product.checks.map((check) => {
                const fixAt = CHECK_STEP[check.key];
                return (
                  <li
                    key={check.key}
                    className="bg-sunken flex flex-wrap items-center justify-between gap-3 rounded-xl px-3 py-2"
                  >
                    <span className="flex items-center gap-2">
                      {check.ok ? (
                        <CircleCheck aria-hidden className="text-success size-5 shrink-0" />
                      ) : (
                        <Circle aria-hidden className="text-muted size-5 shrink-0" />
                      )}
                      <span>{t(`checks.${check.key}`)}</span>
                      <span className="sr-only">{check.ok ? t('checkOk') : t('checkMissing')}</span>
                    </span>
                    {!check.ok && fixAt ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          goTo(fixAt);
                        }}
                      >
                        {t('fixIn', { step: t(`steps.${fixAt}`) })}
                      </Button>
                    ) : null}
                    {!check.ok && check.key === 'STORE_APPROVED' ? (
                      <Link
                        href={`/seller/stores/${storeId}/application`}
                        className="link t-small hl rounded-md px-1"
                      >
                        {t('seeApplication')}
                      </Link>
                    ) : null}
                  </li>
                );
              })}
            </ul>

            {product.warnings.length > 0 ? (
              <Alert tone="warning" title={t('warningsTitle')}>
                <ul className="list-disc ps-5">
                  {product.warnings.map((w) => (
                    <li key={w.code}>{t(`warnings.${w.code}`, { phrase: w.phrase })}</li>
                  ))}
                </ul>
                <p className="mt-1">{t('warningsNote')}</p>
              </Alert>
            ) : null}

            {actionError ? (
              <Alert
                tone="danger"
                title={actionError === 'PUBLISH_BLOCKED' ? t('notReady') : t('actionFailed')}
              />
            ) : null}

            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                {product.actions.includes('publish') ? (
                  <Button
                    loading={acting === 'publish'}
                    disabled={failing.length > 0 || saveState !== 'saved' || acting !== null}
                    onClick={() => void act('publish')}
                  >
                    <Rocket aria-hidden className="size-4" />
                    {t('actions.publish')}
                  </Button>
                ) : null}
                {product.actions.includes('unpublish') ? (
                  <Button
                    variant="secondary"
                    loading={acting === 'unpublish'}
                    disabled={acting !== null}
                    onClick={() => void act('unpublish')}
                  >
                    {t('actions.unpublish')}
                  </Button>
                ) : null}
                {product.actions.includes('restore') ? (
                  <Button
                    variant="secondary"
                    loading={acting === 'restore'}
                    disabled={acting !== null}
                    onClick={() => void act('restore')}
                  >
                    {t('actions.restore')}
                  </Button>
                ) : null}
                {product.actions.includes('archive') ? (
                  <ConfirmButton
                    label={t('actions.archive')}
                    confirm={t('confirmArchive')}
                    busy={acting === 'archive'}
                    disabled={acting !== null}
                    onConfirm={() => void act('archive')}
                  />
                ) : null}
                {product.status === 'DRAFT' && !product.variants.some((v) => v.hasHistory) ? (
                  <ConfirmButton
                    label={t('actions.delete')}
                    confirm={t('confirmDelete')}
                    danger
                    busy={acting === 'delete'}
                    disabled={acting !== null}
                    onConfirm={() => void act('delete')}
                  />
                ) : null}
              </div>
            ) : null}
            {failing.length > 0 && product.actions.includes('publish') ? (
              <p className="t-small text-muted flex items-center gap-1.5">
                <CircleAlert aria-hidden className="size-4 shrink-0" />
                {t('publishNeeds', { count: failing.length })}
              </p>
            ) : null}
          </div>
        ) : null}

        {step !== 'publish' ? (
          <div className="flex flex-wrap justify-between gap-2">
            {index > 0 ? (
              <Button
                variant="ghost"
                onClick={() => {
                  const previous = STEPS[index - 1];
                  if (previous) goTo(previous);
                }}
              >
                {t('back')}
              </Button>
            ) : (
              <span />
            )}
            <Button
              onClick={() => {
                const next = STEPS[index + 1];
                if (next) goTo(next);
              }}
            >
              {t('next')}
            </Button>
          </div>
        ) : null}
      </Case>
    </div>
  );
}

function SaveIndicator({ state, onRetry }: { state: SaveState | null; onRetry: () => void }) {
  const t = useTranslations('catalog');
  if (state === null) return null;
  const view: Record<SaveState, { icon: LucideIcon; text: string; tone: string; spin?: boolean }> =
    {
      saved: { icon: CloudCheck, text: t('save.saved'), tone: 'text-success' },
      pending: { icon: LoaderCircle, text: t('save.pending'), tone: 'text-muted' },
      saving: { icon: LoaderCircle, text: t('save.saving'), tone: 'text-muted', spin: true },
      invalid: { icon: TriangleAlert, text: t('save.invalid'), tone: 'text-warning' },
      error: { icon: CircleAlert, text: t('save.error'), tone: 'text-danger' },
      conflict: { icon: CircleAlert, text: t('save.conflict'), tone: 'text-danger' },
      blocked: { icon: TriangleAlert, text: t('save.blocked'), tone: 'text-warning' },
    };
  const { icon: Icon, text, tone, spin } = view[state];
  return (
    <div className={cn('t-small glass flex items-center gap-2 rounded-full px-3 py-1.5', tone)}>
      <Icon aria-hidden className={cn('size-4', spin && 'spinner')} />
      <span role="status" aria-live="polite">
        {text}
      </span>
      {state === 'error' ? (
        <button type="button" onClick={onRetry} className="link hl rounded-md px-1">
          {t('save.retry')}
        </button>
      ) : null}
    </div>
  );
}

/** Asks once more, in place, before something that is hard to undo. */
function ConfirmButton({
  label,
  confirm,
  danger = false,
  busy,
  disabled,
  onConfirm,
}: {
  label: string;
  confirm: string;
  danger?: boolean;
  busy: boolean;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations('catalog');
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button
        variant={danger ? 'danger' : 'secondary'}
        disabled={disabled}
        onClick={() => {
          setAsking(true);
        }}
      >
        {label}
      </Button>
    );
  }
  return (
    <span className="bg-sunken flex flex-wrap items-center gap-2 rounded-full py-1 ps-4 pe-1">
      <span className="t-small">{confirm}</span>
      <Button size="sm" variant={danger ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}>
        {t('confirmYes', { action: label })}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setAsking(false);
        }}
      >
        {t('cancel')}
      </Button>
    </span>
  );
}
