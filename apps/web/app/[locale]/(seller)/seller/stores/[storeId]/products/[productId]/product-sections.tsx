'use client';

import {
  BASE_MATERIALS,
  METALS,
  MIN_DESCRIPTION,
  mgToTola,
  PLATINGS,
  PURITY_PRESETS,
  type Category,
  type Collection,
  type FieldError,
  type StoreType,
  type Variant,
} from '@zewarhub/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { Button } from '@/components/ui/button';
import { Figure } from '@/components/ui/content';
import { SelectField, TextareaField, TextField } from '@/components/ui/field';
import { apiRequest, ApiError } from '@/lib/api-client';
import { gramsToMg } from '@/lib/catalog';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import {
  emptyVariant,
  newKey,
  type FormErrors,
  type ProductForm,
  type VariantDraft,
} from '@/lib/product-form';

type SectionProps = {
  form: ProductForm;
  setForm: Dispatch<SetStateAction<ProductForm>>;
  errors: FormErrors;
  productType: StoreType;
};

function useErrorText(errors: FormErrors) {
  const t = useTranslations('catalog.errors');
  return (path: string) => {
    const key = errors[path];
    return key ? t(key as Parameters<typeof t>[0]) : undefined;
  };
}

export function BasicsSection({
  form,
  setForm,
  errors,
  productType,
  categories,
  collections,
  storeId,
  onCollectionCreated,
}: SectionProps & {
  categories: Category[];
  collections: Collection[];
  storeId: string;
  onCollectionCreated: (collection: Collection) => void;
}) {
  const t = useTranslations('catalog');
  const locale = useLocale();
  const error = useErrorText(errors);
  const [newCollection, setNewCollection] = useState('');
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const set = (key: keyof ProductForm, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };
  const suitable = categories.filter((c) => c.productTypes.includes(productType));

  async function createCollection() {
    const name = newCollection.trim();
    if (name.length < 2) {
      setCollectionError(t('errors.collectionName'));
      return;
    }
    setCreating(true);
    setCollectionError(null);
    try {
      const created = await apiRequest<Collection>(`/v1/stores/${storeId}/collections`, {
        body: { name },
      });
      onCollectionCreated(created);
      setNewCollection('');
    } catch (caught) {
      setCollectionError(
        caught instanceof ApiError && caught.code === 'CONFLICT'
          ? t('errors.collectionTaken')
          : t('errors.collectionFailed'),
      );
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 md:grid-cols-2">
        <TextField
          label={t('fields.titleEn')}
          hint={t('hints.titleEn')}
          value={form.titleEn}
          required
          maxLength={140}
          lang="en"
          dir="ltr"
          error={error('titleEn')}
          onChange={(event) => {
            set('titleEn', event.target.value);
          }}
        />
        <TextField
          label={t('fields.titleUr')}
          hint={t('hints.titleUr')}
          value={form.titleUr}
          maxLength={140}
          lang="ur"
          dir="rtl"
          onChange={(event) => {
            set('titleUr', event.target.value);
          }}
        />
        <TextareaField
          label={t('fields.descriptionEn')}
          hint={t('hints.descriptionEn', { count: MIN_DESCRIPTION })}
          value={form.descriptionEn}
          rows={5}
          maxLength={5000}
          lang="en"
          dir="ltr"
          onChange={(event) => {
            set('descriptionEn', event.target.value);
          }}
        />
        <TextareaField
          label={t('fields.descriptionUr')}
          value={form.descriptionUr}
          rows={5}
          maxLength={5000}
          lang="ur"
          dir="rtl"
          onChange={(event) => {
            set('descriptionUr', event.target.value);
          }}
        />
        <SelectField
          label={t('fields.category')}
          value={form.categoryId}
          onChange={(event) => {
            set('categoryId', event.target.value);
          }}
        >
          <option value="">{t('choose')}</option>
          {suitable.map((c) => (
            <option key={c.id} value={c.id}>
              {locale === 'ur' ? c.nameUr : c.nameEn}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('fields.tags')}
          hint={t('hints.tags')}
          value={form.tags}
          maxLength={400}
          onChange={(event) => {
            set('tags', event.target.value);
          }}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-medium">{t('fields.collections')}</legend>
        {collections.length === 0 ? (
          <p className="t-small text-muted">{t('noCollections')}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {collections.map((c) => {
              const checked = form.collectionIds.includes(c.id);
              return (
                <label
                  key={c.id}
                  className={cn(
                    'hl queue-chip inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 has-focus-visible:outline-2',
                    checked ? 'queue-chip-active gem-emerald font-semibold' : 'border-rule',
                  )}
                >
                  <input
                    type="checkbox"
                    className="accent-accent size-5"
                    checked={checked}
                    onChange={() => {
                      setForm((current) => ({
                        ...current,
                        collectionIds: checked
                          ? current.collectionIds.filter((id) => id !== c.id)
                          : [...current.collectionIds, c.id],
                      }));
                    }}
                  />
                  {c.name}
                </label>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-56 flex-1 sm:max-w-sm">
            <TextField
              label={t('fields.newCollection')}
              value={newCollection}
              maxLength={60}
              error={collectionError ?? undefined}
              onChange={(event) => {
                setNewCollection(event.target.value);
              }}
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            loading={creating}
            onClick={() => void createCollection()}
          >
            <Plus aria-hidden className="size-4" />
            {t('addCollection')}
          </Button>
        </div>
      </fieldset>
    </div>
  );
}

export function DetailsSection({ form, setForm, errors, productType }: SectionProps) {
  const t = useTranslations('catalog');
  const error = useErrorText(errors);
  const set = (key: keyof ProductForm, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  if (productType === 'ARTIFICIAL_JEWELLERY') {
    return (
      <div className="grid gap-5 md:grid-cols-2">
        <SelectField
          label={t('fields.baseMaterial')}
          value={form.baseMaterial}
          required
          onChange={(event) => {
            set('baseMaterial', event.target.value);
          }}
        >
          <option value="">{t('choose')}</option>
          {BASE_MATERIALS.map((m) => (
            <option key={m} value={m}>
              {t(`baseMaterials.${m}`)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t('fields.plating')}
          hint={t('hints.plating')}
          value={form.plating}
          required
          onChange={(event) => {
            set('plating', event.target.value);
          }}
        >
          <option value="">{t('choose')}</option>
          {PLATINGS.map((p) => (
            <option key={p} value={p}>
              {t(`platings.${p}`)}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('fields.stones')}
          hint={t('hints.stones')}
          value={form.stones}
          maxLength={200}
          onChange={(event) => {
            set('stones', event.target.value);
          }}
        />
      </div>
    );
  }

  if (productType === 'HANDMADE_ART') {
    return (
      <div className="flex flex-col gap-5">
        <div className="grid gap-5 md:grid-cols-2">
          <TextField
            label={t('fields.material')}
            hint={t('hints.material')}
            value={form.material}
            required
            maxLength={120}
            onChange={(event) => {
              set('material', event.target.value);
            }}
          />
          <TextField
            label={t('fields.technique')}
            hint={t('hints.technique')}
            value={form.technique}
            maxLength={120}
            onChange={(event) => {
              set('technique', event.target.value);
            }}
          />
          <TextField
            label={t('fields.maker')}
            value={form.maker}
            maxLength={120}
            onChange={(event) => {
              set('maker', event.target.value);
            }}
          />
        </div>
        <fieldset>
          <legend className="mb-1 font-medium">{t('fields.dimensions')}</legend>
          <div className="grid grid-cols-3 gap-3">
            {(['lengthMm', 'widthMm', 'heightMm'] as const).map((key) => (
              <TextField
                key={key}
                label={t(`fields.${key}`)}
                value={form[key]}
                inputMode="numeric"
                dir="ltr"
                error={error(key)}
                onChange={(event) => {
                  set(key, event.target.value);
                }}
              />
            ))}
          </div>
        </fieldset>
      </div>
    );
  }

  const presets = PURITY_PRESETS.filter((p) => p.metal === form.metal);
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 md:grid-cols-2">
        <SelectField
          label={t('fields.metal')}
          value={form.metal}
          required
          onChange={(event) => {
            set('metal', event.target.value);
          }}
        >
          <option value="">{t('choose')}</option>
          {METALS.map((m) => (
            <option key={m} value={m}>
              {t(`metals.${m}`)}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('fields.fineness')}
          hint={t('hints.fineness')}
          value={form.fineness}
          required
          inputMode="numeric"
          dir="ltr"
          error={error('fineness')}
          onChange={(event) => {
            set('fineness', event.target.value);
          }}
        />
      </div>
      {presets.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="t-small text-muted">{t('commonPurities')}</span>
          {presets.map((p) => {
            const active = form.fineness === String(p.fineness);
            return (
              <button
                key={p.label}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  set('fineness', String(p.fineness));
                }}
                className={cn(
                  'hl queue-chip inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4',
                  active ? 'queue-chip-active gem-gold font-semibold' : 'border-rule',
                )}
              >
                <Figure>{p.label}</Figure>
                <span className="t-small text-muted">
                  <Figure>{p.fineness}</Figure>
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
      <TextField
        label={t('fields.hallmark')}
        hint={t('hints.hallmark')}
        value={form.hallmark}
        maxLength={120}
        onChange={(event) => {
          set('hallmark', event.target.value);
        }}
      />

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 font-medium">{t('fields.gemstones')}</legend>
        {form.gemstones.length === 0 ? (
          <p className="t-small text-muted">{t('noGemstones')}</p>
        ) : null}
        {form.gemstones.map((g, index) => (
          <div
            key={g.key}
            className="bg-sunken grid items-end gap-3 rounded-2xl p-3 sm:grid-cols-[2fr_1fr_1fr_auto]"
          >
            <TextField
              label={t('fields.gemKind')}
              value={g.kind}
              maxLength={60}
              onChange={(event) => {
                updateGem(setForm, index, { kind: event.target.value });
              }}
            />
            <TextField
              label={t('fields.gemCount')}
              value={g.count}
              inputMode="numeric"
              dir="ltr"
              error={error(`gemstones.${String(index)}.count`)}
              onChange={(event) => {
                updateGem(setForm, index, { count: event.target.value });
              }}
            />
            <TextField
              label={t('fields.gemCarats')}
              value={g.carats}
              inputMode="decimal"
              dir="ltr"
              error={error(`gemstones.${String(index)}.carats`)}
              onChange={(event) => {
                updateGem(setForm, index, { carats: event.target.value });
              }}
            />
            <button
              type="button"
              className="remove-x relative mb-1.5"
              aria-label={t('removeGem', { name: g.kind || String(index + 1) })}
              onClick={() => {
                setForm((current) => ({
                  ...current,
                  gemstones: current.gemstones.filter((_, i) => i !== index),
                }));
              }}
            >
              <Trash2 aria-hidden className="size-4" />
            </button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setForm((current) => ({
                ...current,
                gemstones: [
                  ...current.gemstones,
                  { key: newKey(), kind: '', count: '1', carats: '' },
                ],
              }));
            }}
          >
            <Plus aria-hidden className="size-4" />
            {t('addGem')}
          </Button>
        </div>
      </fieldset>
    </div>
  );
}

function updateGem(
  setForm: Dispatch<SetStateAction<ProductForm>>,
  index: number,
  change: Partial<ProductForm['gemstones'][number]>,
) {
  setForm((current) => ({
    ...current,
    gemstones: current.gemstones.map((g, i) => (i === index ? { ...g, ...change } : g)),
  }));
}

export function VariantsSection({
  form,
  setForm,
  errors,
  serverErrors,
  productType,
  variants,
}: SectionProps & { serverErrors: FieldError[]; variants: Variant[] }) {
  const t = useTranslations('catalog');
  const locale = useLocale();
  const error = useErrorText(errors);
  const fine = productType === 'FINE_JEWELLERY';
  const history = new Map(variants.map((v) => [v.id, v.hasHistory]));
  const serverError = (path: string) =>
    serverErrors.some((e) => e.path === path) ? t('errors.skuInUse') : undefined;
  const update = (index: number, change: Partial<VariantDraft>) => {
    setForm((current) => ({
      ...current,
      variants: current.variants.map((v, i) => (i === index ? { ...v, ...change } : v)),
    }));
  };
  const tola = (grams: string) => {
    const mg = gramsToMg(grams);
    return typeof mg === 'number' && mg > 0
      ? t('tola', { value: formatNumber(Number(mgToTola(mg).toFixed(3)), locale) })
      : undefined;
  };

  return (
    <div className="flex flex-col gap-4">
      {form.variants.map((v, index) => {
        const locked = v.id ? (history.get(v.id) ?? false) : false;
        const path = (field: string) => `variants.${String(index)}.${field}`;
        return (
          <section
            key={v.key}
            aria-label={t('variantN', { n: index + 1 })}
            className="bg-sunken flex flex-col gap-4 rounded-2xl p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">{v.label || t('variantN', { n: index + 1 })}</h3>
              {form.variants.length > 1 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={locked}
                  onClick={() => {
                    setForm((current) => ({
                      ...current,
                      variants: current.variants.filter((_, i) => i !== index),
                    }));
                  }}
                >
                  <Trash2 aria-hidden className="size-4" />
                  {t('removeVariant')}
                </Button>
              ) : null}
            </div>
            {locked ? <p className="t-small text-muted">{t('variantLocked')}</p> : null}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <TextField
                label={t('fields.variantLabel')}
                hint={t('hints.variantLabel')}
                value={v.label}
                maxLength={60}
                onChange={(event) => {
                  update(index, { label: event.target.value });
                }}
              />
              <TextField
                label={t('fields.sku')}
                hint={t('hints.sku')}
                value={v.sku}
                required
                maxLength={40}
                dir="ltr"
                autoCapitalize="characters"
                error={error(path('sku')) ?? serverError(path('sku'))}
                onChange={(event) => {
                  update(index, { sku: event.target.value });
                }}
              />
              <TextField
                label={t('fields.price')}
                hint={t('hints.price')}
                value={v.price}
                required
                inputMode="decimal"
                dir="ltr"
                error={error(path('price'))}
                onChange={(event) => {
                  update(index, { price: event.target.value });
                }}
              />
              <TextField
                label={t('fields.size')}
                value={v.size}
                maxLength={30}
                onChange={(event) => {
                  update(index, { size: event.target.value });
                }}
              />
              {fine ? (
                <>
                  <TextField
                    label={t('fields.gross')}
                    hint={tola(v.gross) ?? t('hints.grams')}
                    value={v.gross}
                    inputMode="decimal"
                    dir="ltr"
                    error={error(path('gross'))}
                    onChange={(event) => {
                      update(index, { gross: event.target.value });
                    }}
                  />
                  <TextField
                    label={t('fields.net')}
                    hint={tola(v.net) ?? t('hints.net')}
                    value={v.net}
                    required
                    inputMode="decimal"
                    dir="ltr"
                    error={error(path('net'))}
                    onChange={(event) => {
                      update(index, { net: event.target.value });
                    }}
                  />
                </>
              ) : null}
            </div>
          </section>
        );
      })}
      <div>
        <Button
          type="button"
          variant="secondary"
          disabled={form.variants.length >= 50}
          onClick={() => {
            setForm((current) => ({ ...current, variants: [...current.variants, emptyVariant()] }));
          }}
        >
          <Plus aria-hidden className="size-4" />
          {t('addVariant')}
        </Button>
      </div>
    </div>
  );
}
