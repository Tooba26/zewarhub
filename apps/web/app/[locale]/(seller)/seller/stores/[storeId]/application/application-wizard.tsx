'use client';

import {
  applicationFieldsSchema,
  BUSINESS_KINDS,
  CNIC_PATTERN,
  DOCUMENT_KINDS,
  NTN_PATTERN,
  PROVINCES,
  REQUIRED_DOCUMENT_KINDS,
  REQUIRED_FIELDS,
  STORE_TYPES,
  type Application,
  type ApplicationFieldKey,
  type DocumentKind,
  type FileSummary,
  type StoreType,
  type UpdateApplication,
} from '@zewarhub/contracts';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Building2,
  Check,
  CircleCheck,
  FileText,
  Globe,
  IdCard,
  MapPin,
  Pencil,
  Send,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import {
  SECTIONS,
  SectionDetails,
  sectionOf,
  useItemLabel,
  type Section,
} from '@/components/applications/application-details';
import { JewelArt } from '@/components/brand/brand';
import { Button, LinkButton } from '@/components/ui/button';
import { ClientForm, useHydrated } from '@/components/ui/client-form';
import { Case, GemChip, type Gem } from '@/components/ui/content';
import { Alert } from '@/components/ui/feedback';
import { Checkbox, SelectField, TextareaField, TextField } from '@/components/ui/field';
import { useRouter } from '@/i18n/navigation';
import { ApiError, apiRequest } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import type { ArtKind } from '@/lib/sample-data';
import { DocumentsManager } from '../documents/documents-manager';

const STEPS = [...SECTIONS, 'review'] as const;
type Step = (typeof STEPS)[number];

const STEP_ICONS: Record<Step, LucideIcon> = {
  business: Building2,
  location: MapPin,
  online: Globe,
  identity: IdCard,
  documents: FileText,
  review: BadgeCheck,
};
const STEP_GEMS: Record<Step, Gem> = {
  business: 'gold',
  location: 'sapphire',
  online: 'amethyst',
  identity: 'emerald',
  documents: 'ruby',
  review: 'gold',
};
const TYPE_ART: Record<StoreType, ArtKind> = {
  FINE_JEWELLERY: 'choker',
  ARTIFICIAL_JEWELLERY: 'jhumka',
  HANDMADE_ART: 'necklace',
};

type TextKey = Exclude<ApplicationFieldKey, 'storeTypes' | 'hasPhysicalShop' | 'yearsInBusiness'>;

interface Form {
  storeTypes: StoreType[];
  text: Record<TextKey | 'yearsInBusiness', string>;
  hasPhysicalShop: '' | 'yes' | 'no';
  cnic: string;
  ntn: string;
  documents: Partial<Record<DocumentKind, string>>;
}

type ErrorKey = 'invalid' | 'phone' | 'cnic' | 'ntn' | 'website' | 'instagram' | 'description';
type Errors = Partial<Record<string, ErrorKey>>;

function formFrom(app: Application): Form {
  const f = app.fields;
  const text = (value: string | number | null) => (value === null ? '' : String(value));
  return {
    storeTypes: f.storeTypes ?? [],
    text: {
      legalName: text(f.legalName),
      businessKind: text(f.businessKind),
      description: text(f.description),
      yearsInBusiness: text(f.yearsInBusiness),
      province: text(f.province),
      city: text(f.city),
      addressLine: text(f.addressLine),
      contactPhone: text(f.contactPhone),
      contactEmail: text(f.contactEmail),
      website: text(f.website),
      instagram: text(f.instagram),
      facebook: text(f.facebook),
    },
    hasPhysicalShop: f.hasPhysicalShop === null ? '' : f.hasPhysicalShop ? 'yes' : 'no',
    cnic: '',
    ntn: '',
    documents: Object.fromEntries(app.documents.map((d) => [d.kind, d.fileId])),
  };
}

/** 0300 1234567, 92300… and +92 300 … all become +923001234567. */
export function normalisePhone(value: string): string {
  const digits = value.replace(/[\s()-]/g, '');
  if (/^0\d{9,10}$/.test(digits)) return `+92${digits.slice(1)}`;
  if (/^92\d{9,10}$/.test(digits)) return `+${digits}`;
  return digits;
}

const ERROR_FOR: Partial<Record<string, ErrorKey>> = {
  contactPhone: 'phone',
  website: 'website',
  facebook: 'website',
  instagram: 'instagram',
  description: 'description',
};

/** Builds the save for one step, checking formats. Empty fields are allowed in a draft. */
function patchFor(
  step: Section,
  form: Form,
): { patch: Partial<UpdateApplication>; errors: Errors } {
  const patch: Record<string, unknown> = {};
  const errors: Errors = {};
  const check = (key: ApplicationFieldKey, value: unknown) => {
    if (value === null) {
      patch[key] = null;
      return;
    }
    const parsed = applicationFieldsSchema.shape[key].safeParse(value);
    if (parsed.success) patch[key] = parsed.data;
    else errors[key] = ERROR_FOR[key] ?? 'invalid';
  };
  const text = (key: TextKey) => {
    const value = form.text[key].trim();
    check(key, value ? (key === 'contactPhone' ? normalisePhone(value) : value) : null);
  };

  if (step === 'business') {
    check('storeTypes', form.storeTypes.length ? form.storeTypes : null);
    text('legalName');
    text('businessKind');
    text('description');
    const years = form.text.yearsInBusiness.trim();
    check('yearsInBusiness', years ? Number(years) : null);
  }
  if (step === 'location') {
    text('province');
    text('city');
    text('addressLine');
    check('hasPhysicalShop', form.hasPhysicalShop ? form.hasPhysicalShop === 'yes' : null);
    text('contactPhone');
    text('contactEmail');
  }
  if (step === 'online') {
    text('website');
    text('instagram');
    text('facebook');
  }
  if (step === 'identity') {
    // Blank keeps what is saved: the full number never comes back to the browser.
    const cnic = form.cnic.trim();
    if (cnic) {
      if (CNIC_PATTERN.test(cnic)) patch['cnic'] = cnic;
      else errors['cnic'] = 'cnic';
    }
    const ntn = form.ntn.trim();
    if (ntn) {
      if (NTN_PATTERN.test(ntn)) patch['ntn'] = ntn;
      else errors['ntn'] = 'ntn';
    }
  }
  if (step === 'documents') {
    patch['documents'] = DOCUMENT_KINDS.flatMap((kind) => {
      const fileId = form.documents[kind];
      return fileId ? [{ kind, fileId }] : [];
    });
  }
  return { patch: patch, errors };
}

export function ApplicationWizard({
  storeId,
  initial,
  files,
}: {
  storeId: string;
  initial: Application;
  files: FileSummary[];
}) {
  const t = useTranslations('application');
  const itemLabel = useItemLabel();
  const router = useRouter();
  const hydrated = useHydrated();
  const [app, setApp] = useState(initial);
  const [form, setForm] = useState(() => formFrom(initial));
  const [step, setStep] = useState<Step>(() => {
    // Back from a reviewer's request, start at the first thing they asked about.
    const first = initial.openRequest?.items.map(sectionOf).find(Boolean);
    return first ?? 'business';
  });
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<'conflict' | 'failed' | null>(null);
  const [saving, setSaving] = useState(false);
  const [declared, setDeclared] = useState(false);
  const [declarationError, setDeclarationError] = useState(false);
  // Open at first for someone with no files yet; after that it stays as the person left it.
  const [uploadOpen] = useState(files.length === 0);
  const heading = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (moved.current) heading.current?.focus();
    moved.current = true;
  }, [step]);

  useEffect(() => {
    if (Object.keys(errors).length > 0) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [errors]);

  const requested = new Set(app.openRequest?.items.map(sectionOf).filter(Boolean));
  const incomplete = new Set(app.issues.map(sectionOf).filter(Boolean));
  const index = STEPS.indexOf(step);

  function setText(key: keyof Form['text'], value: string) {
    setForm((current) => ({ ...current, text: { ...current.text, [key]: value } }));
    setErrors(({ [key]: _, ...rest }) => rest);
  }

  function goTo(next: Step) {
    setErrors({});
    setFailure(null);
    setStep(next);
  }

  async function save(patch: Partial<UpdateApplication>): Promise<Application | null> {
    setSaving(true);
    setFailure(null);
    try {
      const saved = await apiRequest<Application>(`/v1/stores/${storeId}/application`, {
        method: 'PATCH',
        body: { ...patch, version: app.version },
      });
      setApp(saved);
      return saved;
    } catch (error) {
      setFailure(error instanceof ApiError && error.code === 'CONFLICT' ? 'conflict' : 'failed');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 'review') {
      if (!declared) {
        setDeclarationError(true);
        return;
      }
      setSaving(true);
      setFailure(null);
      try {
        await apiRequest<Application>(`/v1/stores/${storeId}/application/submit`, {
          body: { version: app.version, declaration: true },
        });
        router.refresh();
      } catch (error) {
        setFailure(error instanceof ApiError && error.code === 'CONFLICT' ? 'conflict' : 'failed');
        setSaving(false);
      }
      return;
    }
    const { patch, errors: found } = patchFor(step, form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const saved = await save(patch);
    if (!saved) return;
    if (step === 'identity') setForm((current) => ({ ...current, cnic: '', ntn: '' }));
    goTo(STEPS[index + 1] ?? 'review');
  }

  const err = (key: string) => {
    const code = errors[key];
    return code ? t(`errors.${code}`) : undefined;
  };
  const required = (key: ApplicationFieldKey) => REQUIRED_FIELDS.includes(key);
  const textField = (key: TextKey, extra: Record<string, unknown> = {}) => (
    <TextField
      label={t(`fields.${key}`)}
      name={key}
      value={form.text[key]}
      error={err(key)}
      required={required(key)}
      onChange={(event) => {
        setText(key, event.target.value);
      }}
      {...extra}
    />
  );

  const Icon = STEP_ICONS[step];
  const usable = files.filter((file) => file.status === 'CLEAN' || file.status === 'SCANNING');

  return (
    <div className="flex flex-col gap-6">
      <ol aria-label={t('progress')} className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 sm:gap-2">
        {STEPS.map((key, position) => {
          const StepIcon = STEP_ICONS[key];
          const flagged = key !== 'review' && requested.has(key);
          const missing = key !== 'review' && incomplete.has(key);
          return (
            <li key={key} className="min-w-0">
              <button
                type="button"
                aria-current={key === step ? 'step' : undefined}
                disabled={!hydrated || saving}
                onClick={() => {
                  goTo(key);
                }}
                className="hl flex w-full flex-col items-start gap-1.5 p-1.5 text-start"
              >
                <span
                  aria-hidden
                  className={cn(
                    'h-1 w-full rounded-full transition-colors duration-300',
                    position <= index ? 'bg-gold' : 'bg-rule',
                  )}
                />
                <span
                  className={cn(
                    't-small flex max-w-full items-center gap-1',
                    key === step ? 'text-ink font-semibold' : 'text-muted',
                  )}
                >
                  {!missing && key !== 'review' ? (
                    <Check aria-hidden className="text-success size-3.5 shrink-0" />
                  ) : (
                    <StepIcon aria-hidden className="size-3.5 shrink-0" />
                  )}
                  <span className="break-words">{t(`steps.${key}`)}</span>
                  {flagged ? (
                    <span className="bg-danger ms-0.5 size-2 shrink-0 rounded-full">
                      <span className="sr-only">{t('requestedFlag')}</span>
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <Case gem={STEP_GEMS[step]} className="flex flex-col gap-5">
        <ClientForm ref={formRef} noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
          <div className="flex items-start gap-3">
            <GemChip icon={Icon} />
            <div>
              <h2 ref={heading} tabIndex={-1} className="t-heading">
                {t(`stepTitles.${step}`)}
              </h2>
              <p className="t-small text-muted">{t(`stepLeads.${step}`)}</p>
            </div>
          </div>

          {step === 'business' ? (
            <>
              <fieldset>
                <legend className="mb-1 font-medium">
                  {t('fields.storeTypes')}
                  <span className="text-danger" aria-hidden>
                    {' '}
                    *
                  </span>
                </legend>
                <p className="t-small text-muted mb-2">{t('hints.storeTypes')}</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  {STORE_TYPES.map((type) => {
                    const checked = form.storeTypes.includes(type);
                    return (
                      <label
                        key={type}
                        className={cn(
                          'case case-sheen flex cursor-pointer flex-col p-0 has-focus-visible:outline-2 has-focus-visible:outline-offset-2',
                          checked && 'border-gold border-2',
                        )}
                      >
                        <input
                          type="checkbox"
                          name="storeTypes"
                          value={type}
                          checked={checked}
                          aria-invalid={errors['storeTypes'] ? true : undefined}
                          onChange={() => {
                            setForm((current) => ({
                              ...current,
                              storeTypes: checked
                                ? current.storeTypes.filter((t) => t !== type)
                                : [...current.storeTypes, type],
                            }));
                          }}
                          className="sr-only"
                        />
                        <span className="velvet flex justify-center p-3">
                          <JewelArt kind={TYPE_ART[type]} className="max-w-16" />
                        </span>
                        <span className="flex items-center justify-between gap-2 p-3 font-medium">
                          {t(`storeTypes.${type}`)}
                          {checked ? (
                            <CircleCheck aria-hidden className="text-gold-text size-5 shrink-0" />
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <div className="grid gap-5 sm:grid-cols-2">
                {textField('legalName', {
                  hint: t('hints.legalName'),
                  autoComplete: 'organization',
                })}
                <SelectField
                  label={t('fields.businessKind')}
                  name="businessKind"
                  value={form.text.businessKind}
                  required
                  error={err('businessKind')}
                  onChange={(event) => {
                    setText('businessKind', event.target.value);
                  }}
                >
                  <option value="">{t('choose')}</option>
                  {BUSINESS_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {t(`businessKinds.${kind}`)}
                    </option>
                  ))}
                </SelectField>
              </div>
              <TextareaField
                label={t('fields.description')}
                name="description"
                rows={4}
                value={form.text.description}
                hint={t('hints.description')}
                error={err('description')}
                required
                onChange={(event) => {
                  setText('description', event.target.value);
                }}
              />
              <div className="max-w-48">
                <TextField
                  label={t('fields.yearsInBusiness')}
                  name="yearsInBusiness"
                  inputMode="numeric"
                  dir="ltr"
                  value={form.text.yearsInBusiness}
                  error={err('yearsInBusiness')}
                  onChange={(event) => {
                    setText('yearsInBusiness', event.target.value.replace(/\D/g, '').slice(0, 3));
                  }}
                />
              </div>
            </>
          ) : null}

          {step === 'location' ? (
            <>
              <div className="grid gap-5 sm:grid-cols-2">
                <SelectField
                  label={t('fields.province')}
                  name="province"
                  value={form.text.province}
                  required
                  error={err('province')}
                  onChange={(event) => {
                    setText('province', event.target.value);
                  }}
                >
                  <option value="">{t('choose')}</option>
                  {PROVINCES.map((province) => (
                    <option key={province} value={province}>
                      {t(`provinces.${province}`)}
                    </option>
                  ))}
                </SelectField>
                {textField('city', { autoComplete: 'address-level2' })}
              </div>
              {textField('addressLine', { autoComplete: 'street-address' })}
              <fieldset>
                <legend className="mb-1 font-medium">
                  {t('fields.hasPhysicalShop')}
                  <span className="text-danger" aria-hidden>
                    {' '}
                    *
                  </span>
                </legend>
                <div className="flex flex-wrap gap-2">
                  {(['yes', 'no'] as const).map((choice) => (
                    <label
                      key={choice}
                      className={cn(
                        'hl border-rule flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 has-focus-visible:outline-2',
                        form.hasPhysicalShop === choice && 'border-gold bg-gold/10 font-semibold',
                      )}
                    >
                      <input
                        type="radio"
                        name="hasPhysicalShop"
                        value={choice}
                        checked={form.hasPhysicalShop === choice}
                        onChange={() => {
                          setForm((current) => ({ ...current, hasPhysicalShop: choice }));
                        }}
                        className="accent-accent"
                      />
                      {t(choice === 'yes' ? 'shopYes' : 'shopNo')}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-5 sm:grid-cols-2">
                {textField('contactPhone', {
                  type: 'tel',
                  dir: 'ltr',
                  autoComplete: 'tel',
                  placeholder: '0300 1234567',
                  hint: t('hints.contactPhone'),
                })}
                {textField('contactEmail', { type: 'email', dir: 'ltr', autoComplete: 'email' })}
              </div>
            </>
          ) : null}

          {step === 'online' ? (
            <>
              <Alert tone="info" title={t('onlineOptional')} />
              {textField('website', {
                type: 'url',
                dir: 'ltr',
                placeholder: 'https://',
                hint: t('hints.website'),
              })}
              <div className="grid gap-5 sm:grid-cols-2">
                {textField('instagram', { dir: 'ltr', placeholder: '@yourshop' })}
                {textField('facebook', {
                  type: 'url',
                  dir: 'ltr',
                  placeholder: 'https://facebook.com/…',
                })}
              </div>
            </>
          ) : null}

          {step === 'identity' ? (
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField
                label={t('fields.cnic')}
                name="cnic"
                dir="ltr"
                inputMode="numeric"
                autoComplete="off"
                placeholder="35202-1234567-1"
                required
                value={form.cnic}
                error={err('cnic')}
                hint={
                  app.cnicLast4 ? t('hints.cnicSaved', { last4: app.cnicLast4 }) : t('hints.cnic')
                }
                onChange={(event) => {
                  setForm((current) => ({ ...current, cnic: event.target.value }));
                  setErrors(({ cnic: _, ...rest }) => rest);
                }}
              />
              <TextField
                label={t('fields.ntn')}
                name="ntn"
                dir="ltr"
                inputMode="numeric"
                autoComplete="off"
                placeholder="1234567-8"
                value={form.ntn}
                error={err('ntn')}
                hint={
                  app.ntnLast4
                    ? t('hints.ntnSaved', { last4: app.ntnLast4 })
                    : form.storeTypes.includes('FINE_JEWELLERY')
                      ? t('hints.ntnFine')
                      : t('hints.ntn')
                }
                onChange={(event) => {
                  setForm((current) => ({ ...current, ntn: event.target.value }));
                  setErrors(({ ntn: _, ...rest }) => rest);
                }}
              />
              <p className="t-small text-muted sm:col-span-2">{t('identityPrivacy')}</p>
            </div>
          ) : null}

          {step === 'documents' ? (
            <>
              <div className="grid gap-5 sm:grid-cols-2">
                {DOCUMENT_KINDS.map((kind) => (
                  <SelectField
                    key={kind}
                    label={t(`documentKinds.${kind}`)}
                    name={`document-${kind}`}
                    hint={t(`documentHints.${kind}`)}
                    required={REQUIRED_DOCUMENT_KINDS.includes(kind)}
                    value={form.documents[kind] ?? ''}
                    onChange={(event) => {
                      const fileId = event.target.value;
                      setForm((current) => ({
                        ...current,
                        documents: { ...current.documents, [kind]: fileId },
                      }));
                    }}
                  >
                    <option value="">{usable.length ? t('chooseFile') : t('noFiles')}</option>
                    {usable.map((file) => (
                      <option key={file.id} value={file.id}>
                        {file.status === 'SCANNING'
                          ? t('fileChecking', { name: file.fileName })
                          : file.fileName}
                      </option>
                    ))}
                  </SelectField>
                ))}
              </div>
              <details className="border-rule rounded-xl border p-4" open={uploadOpen}>
                <summary className="cursor-pointer font-medium">{t('uploadHere')}</summary>
                <div className="mt-4">
                  <DocumentsManager storeId={storeId} files={files} canUpload />
                </div>
              </details>
            </>
          ) : null}

          {step === 'review' ? (
            <ReviewStep
              app={app}
              itemLabel={itemLabel}
              onEdit={goTo}
              declared={declared}
              declarationError={declarationError}
              onDeclare={(value) => {
                setDeclared(value);
                setDeclarationError(false);
              }}
            />
          ) : null}

          {failure ? (
            <div role="alert">
              <Alert tone="danger" title={t(failure === 'conflict' ? 'conflict' : 'saveFailed')} />
            </div>
          ) : null}

          <div className="flex flex-wrap justify-between gap-3">
            {index > 0 ? (
              <Button
                variant="ghost"
                onClick={() => {
                  goTo(STEPS[index - 1] ?? 'business');
                }}
              >
                <ArrowLeft aria-hidden className="mirror-rtl size-4" />
                {t('back')}
              </Button>
            ) : (
              <span />
            )}
            {step === 'review' ? (
              <Button type="submit" loading={saving} disabled={app.issues.length > 0}>
                <Send aria-hidden className="mirror-rtl size-4" />
                {t('submit')}
              </Button>
            ) : (
              <Button type="submit" loading={saving}>
                {t('saveContinue')}
                <ArrowRight aria-hidden className="mirror-rtl size-4" />
              </Button>
            )}
          </div>
        </ClientForm>
      </Case>
    </div>
  );
}

function ReviewStep({
  app,
  itemLabel,
  onEdit,
  declared,
  declarationError,
  onDeclare,
}: {
  app: Application;
  itemLabel: (item: string) => string;
  onEdit: (step: Step) => void;
  declared: boolean;
  declarationError: boolean;
  onDeclare: (value: boolean) => void;
}) {
  const t = useTranslations('application');
  return (
    <div className="flex flex-col gap-4">
      {app.issues.length > 0 ? (
        <Alert tone="warning" title={t('issuesTitle')}>
          <ul className="mt-2 flex flex-col gap-1">
            {app.issues.map((issue) => {
              const section = sectionOf(issue);
              return (
                <li key={issue} className="flex flex-wrap items-center gap-2">
                  <span>{itemLabel(issue)}</span>
                  {issue === 'phoneVerified' ? (
                    <LinkButton href="/seller/security" variant="ghost" size="sm">
                      {t('verifyPhone')}
                    </LinkButton>
                  ) : section ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        onEdit(section);
                      }}
                    >
                      {t('fix')}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Alert>
      ) : (
        <Alert tone="success" title={t('readyTitle')}>
          {t('readyBody')}
        </Alert>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {SECTIONS.map((section) => (
          <ReviewGroup
            key={section}
            title={t(`steps.${section}`)}
            editLabel={t('edit')}
            onEdit={() => {
              onEdit(section);
            }}
          >
            <SectionDetails
              section={section}
              values={app.fields}
              cnicLast4={app.cnicLast4}
              ntnLast4={app.ntnLast4}
              documents={app.documents}
            />
          </ReviewGroup>
        ))}
      </div>

      <div>
        <Checkbox
          label={t('declaration')}
          name="declaration"
          checked={declared}
          aria-invalid={declarationError ? true : undefined}
          aria-describedby={declarationError ? 'declaration-error' : undefined}
          onChange={(event) => {
            onDeclare(event.target.checked);
          }}
        />
        {declarationError ? (
          <p id="declaration-error" className="t-small text-danger">
            {t('declarationRequired')}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function ReviewGroup({
  title,
  editLabel,
  onEdit,
  children,
}: {
  title: string;
  editLabel: string;
  onEdit: () => void;
  children: ReactNode;
}) {
  return (
    <section className="border-rule bg-surface rounded-xl border p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`${editLabel}: ${title}`}>
          <Pencil aria-hidden className="size-3.5" />
          {editLabel}
        </Button>
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}
