'use client';

import { ClientForm } from '@/components/ui/client-form';
import { ArrowLeft, ArrowRight, Check, CircleCheck, Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { JewelArt, Rosette } from '@/components/brand/brand';
import { Button, LinkButton } from '@/components/ui/button';
import { Alert } from '@/components/ui/feedback';
import { TextField } from '@/components/ui/field';
import { cn } from '@/lib/cn';
import type { ArtKind } from '@/lib/sample-data';

const STEPS = ['stepAccount', 'stepStore', 'stepDocuments', 'stepReview'] as const;
const STEP_TITLES = [
  'stepAccountTitle',
  'stepStoreTitle',
  'stepDocumentsTitle',
  'stepReviewTitle',
] as const;

const STORE_TYPES = [
  { value: 'fine', art: 'choker', key: 'typeFine' },
  { value: 'artificial', art: 'jhumka', key: 'typeArtificial' },
  { value: 'artifacts', art: 'necklace', key: 'typeArtifacts' },
] as const satisfies readonly { value: string; art: ArtKind; key: string }[];

type Fields = {
  name: string;
  email: string;
  phone: string;
  password: string;
  storeType: string;
  storeName: string;
  city: string;
  cnic: string;
  website: string;
};

type FieldError = 'errorRequired' | 'errorEmail' | 'errorPhone' | 'errorPassword' | 'errorCnic';
type Errors = Partial<Record<keyof Fields, FieldError>>;

const empty: Fields = {
  name: '',
  email: '',
  phone: '',
  password: '',
  storeType: '',
  storeName: '',
  city: '',
  cnic: '',
  website: '',
};

/** Checks only the fields on the current step, so people fix one small set at a time. */
function validate(step: number, fields: Fields): Errors {
  const errors: Errors = {};
  if (step === 0) {
    if (!fields.name.trim()) errors.name = 'errorRequired';
    if (!/^\S+@\S+\.\S+$/.test(fields.email)) errors.email = 'errorEmail';
    if (!/^03\d{2}[ -]?\d{7}$/.test(fields.phone.trim())) errors.phone = 'errorPhone';
    if (fields.password.length < 12) errors.password = 'errorPassword';
  }
  if (step === 1) {
    if (!fields.storeType) errors.storeType = 'errorRequired';
    if (!fields.storeName.trim()) errors.storeName = 'errorRequired';
    if (!fields.city.trim()) errors.city = 'errorRequired';
  }
  if (step === 2 && !/^\d{5}-?\d{7}-?\d$/.test(fields.cnic.trim())) errors.cnic = 'errorCnic';
  return errors;
}

export function RegisterWizard() {
  const t = useTranslations('register');
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [fields, setFields] = useState(empty);
  const [errors, setErrors] = useState<Errors>({});
  const [finished, setFinished] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const moved = useRef(false);

  // Moving focus tells screen reader and keyboard users that the step has changed.
  useEffect(() => {
    if (moved.current) heading.current?.focus();
    moved.current = true;
  }, [step, finished]);

  // Errors appear after the render that sets them, so focus moves to the first one here.
  useEffect(() => {
    if (Object.keys(errors).length > 0) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus();
    }
  }, [errors]);

  function set(key: keyof Fields, value: string) {
    setFields((current) => ({ ...current, [key]: value }));
    setErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([field]) => field !== key)),
    );
  }

  function goTo(next: number) {
    setErrors({});
    setStep(next);
  }

  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === STEPS.length - 1) {
      setFields(empty);
      setFinished(true);
      return;
    }
    const found = validate(step, fields);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setReached((current) => Math.max(current, step + 1));
    goTo(step + 1);
  }

  const text = (key: keyof Fields, label: string, extra: object = {}) => {
    const error = errors[key];
    return (
      <TextField
        label={label}
        name={key}
        value={fields[key]}
        error={error ? t(error) : undefined}
        onChange={(event) => {
          set(key, event.target.value);
        }}
        {...extra}
      />
    );
  };

  const storeTypeKey = STORE_TYPES.find((type) => type.value === fields.storeType)?.key;

  return (
    <main id="content" className="grid flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <aside className="hero hidden flex-col justify-between gap-8 p-10 lg:flex">
        <div>
          <p className="t-title">{t('asideTitle')}</p>
          <p className="mt-3 max-w-sm text-[#cfe0d8]">{t('asideBody')}</p>
        </div>
        <Rosette className="mx-auto w-full max-w-xs" />
      </aside>

      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8 sm:px-8">
        <Alert tone="warning" title={t('previewNotice')} />

        {finished ? (
          <div className="flex flex-col items-start gap-4 py-8">
            <CircleCheck aria-hidden className="text-success size-12" />
            <h1 ref={heading} tabIndex={-1} className="t-title">
              {t('doneTitle')}
            </h1>
            <p className="text-muted">{t('doneBody')}</p>
            <LinkButton href="/design/dashboard">{t('doneAction')}</LinkButton>
          </div>
        ) : (
          <>
            <ol aria-label={t('progress')} className="flex gap-1.5 sm:gap-2">
              {STEPS.map((key, index) => (
                <li key={key} className="min-w-0 flex-1">
                  <button
                    type="button"
                    disabled={index > reached}
                    aria-current={index === step ? 'step' : undefined}
                    onClick={() => {
                      goTo(index);
                    }}
                    className="hl flex w-full flex-col items-start gap-1.5 p-1.5 text-start disabled:cursor-not-allowed"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'h-1 w-full rounded-full',
                        index <= step ? 'bg-gold' : 'bg-rule',
                      )}
                    />
                    <span
                      className={cn(
                        't-small flex max-w-full items-center gap-1',
                        index === step ? 'text-ink font-semibold' : 'text-muted',
                      )}
                    >
                      {index < reached && index !== step ? (
                        <Check aria-hidden className="size-3.5 shrink-0" />
                      ) : null}
                      <span className="break-words">{t(key)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>

            <ClientForm ref={form} noValidate onSubmit={submit} className="flex flex-col gap-5">
              <h1 ref={heading} tabIndex={-1} className="t-title">
                {t(STEP_TITLES[step] ?? 'stepAccountTitle')}
              </h1>

              {step === 0 ? (
                <div className="grid gap-5 sm:grid-cols-2">
                  {text('name', t('name'), { autoComplete: 'name', required: true })}
                  {text('email', t('email'), {
                    type: 'email',
                    dir: 'ltr',
                    autoComplete: 'email',
                    required: true,
                  })}
                  {text('phone', t('phone'), {
                    type: 'tel',
                    dir: 'ltr',
                    autoComplete: 'tel',
                    placeholder: '0300 1234567',
                    required: true,
                  })}
                  {text('password', t('password'), {
                    type: 'password',
                    dir: 'ltr',
                    autoComplete: 'new-password',
                    hint: t('passwordHint'),
                    required: true,
                  })}
                </div>
              ) : null}

              {step === 1 ? (
                <>
                  <fieldset aria-describedby={errors.storeType ? 'store-type-error' : undefined}>
                    <legend className="mb-2 font-medium">{t('storeType')}</legend>
                    <div className="grid gap-3 sm:grid-cols-3">
                      {STORE_TYPES.map(({ value, art, key }) => (
                        <label
                          key={value}
                          className={cn(
                            'case case-sheen outline-focus flex cursor-pointer flex-col has-focus-visible:outline-2 has-focus-visible:outline-offset-2',
                            fields.storeType === value && 'border-gold border-2',
                          )}
                        >
                          <input
                            type="radio"
                            name="storeType"
                            value={value}
                            checked={fields.storeType === value}
                            data-invalid={errors.storeType ? '' : undefined}
                            onChange={() => {
                              set('storeType', value);
                            }}
                            className="sr-only"
                          />
                          <span className="velvet flex justify-center p-3">
                            <JewelArt kind={art} className="max-w-20" />
                          </span>
                          <span className="flex items-center justify-between gap-2 p-3 font-medium">
                            {t(key)}
                            {fields.storeType === value ? (
                              <CircleCheck aria-hidden className="text-gold-text size-5 shrink-0" />
                            ) : null}
                          </span>
                        </label>
                      ))}
                    </div>
                    {errors.storeType ? (
                      <p id="store-type-error" className="t-small text-danger mt-2">
                        {t(errors.storeType)}
                      </p>
                    ) : null}
                  </fieldset>
                  <div className="grid gap-5 sm:grid-cols-2">
                    {text('storeName', t('storeName'), { required: true })}
                    {text('city', t('city'), { required: true })}
                  </div>
                </>
              ) : null}

              {step === 2 ? (
                <div className="flex flex-col gap-5">
                  {text('cnic', t('cnic'), {
                    dir: 'ltr',
                    placeholder: '35202-1234567-1',
                    hint: t('cnicHint'),
                    required: true,
                  })}
                  {text('website', t('website'), {
                    type: 'url',
                    dir: 'ltr',
                    hint: t('websiteHint'),
                  })}
                  <p className="text-muted t-small">{t('documentsLater')}</p>
                </div>
              ) : null}

              {step === 3 ? (
                <div className="flex flex-col gap-3">
                  <ReviewGroup
                    title={t('stepAccount')}
                    editLabel={t('edit')}
                    onEdit={() => {
                      goTo(0);
                    }}
                  >
                    <ReviewRow label={t('name')} value={fields.name} />
                    <ReviewRow label={t('email')} value={fields.email} latin />
                    <ReviewRow label={t('phone')} value={fields.phone} latin />
                  </ReviewGroup>
                  <ReviewGroup
                    title={t('stepStore')}
                    editLabel={t('edit')}
                    onEdit={() => {
                      goTo(1);
                    }}
                  >
                    <ReviewRow label={t('storeType')} value={storeTypeKey ? t(storeTypeKey) : ''} />
                    <ReviewRow label={t('storeName')} value={fields.storeName} />
                    <ReviewRow label={t('city')} value={fields.city} />
                  </ReviewGroup>
                  <ReviewGroup
                    title={t('stepDocuments')}
                    editLabel={t('edit')}
                    onEdit={() => {
                      goTo(2);
                    }}
                  >
                    <ReviewRow label={t('cnic')} value={fields.cnic} latin />
                    {fields.website ? (
                      <ReviewRow label={t('website')} value={fields.website} latin />
                    ) : null}
                  </ReviewGroup>
                </div>
              ) : null}

              <div className="mt-2 flex flex-wrap justify-between gap-3">
                {step > 0 ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      goTo(step - 1);
                    }}
                  >
                    <ArrowLeft aria-hidden className="mirror-rtl size-4" />
                    {t('back')}
                  </Button>
                ) : (
                  <span />
                )}
                <Button type="submit">
                  {step === STEPS.length - 1 ? t('submit') : t('continue')}
                  <ArrowRight aria-hidden className="mirror-rtl size-4" />
                </Button>
              </div>
            </ClientForm>
          </>
        )}
      </div>
    </main>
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
        <h2 className="font-semibold">{title}</h2>
        <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`${editLabel}: ${title}`}>
          <Pencil aria-hidden className="size-3.5" />
          {editLabel}
        </Button>
      </div>
      <dl className="mt-2 flex flex-col gap-1">{children}</dl>
    </section>
  );
}

function ReviewRow({ label, value, latin }: { label: string; value: string; latin?: boolean }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{latin ? <bdi dir="ltr">{value}</bdi> : value}</dd>
    </div>
  );
}
