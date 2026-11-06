import { ArrowRight, PackageOpen } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { Hallmark, Rosette } from '@/components/brand/brand';
import { SiteFooter, SiteHeader } from '@/components/shell/site';
import { Button, LinkButton } from '@/components/ui/button';
import {
  Breadcrumbs,
  Case,
  DataTable,
  Figure,
  Ornament,
  Stepper,
  Td,
  Th,
} from '@/components/ui/content';
import {
  Alert,
  Badge,
  EmptyState,
  ErrorState,
  LoadingRows,
  StatusBadge,
  type ApplicationStatus,
} from '@/components/ui/feedback';
import {
  Checkbox,
  RadioGroup,
  SelectField,
  Switch,
  TextareaField,
  TextField,
} from '@/components/ui/field';
import { fetchApiStatus } from '@/lib/api-status';
import { formatMoney, formatNumber } from '@/lib/format';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';
import { InteractiveTabs, MotionDemo, Overlays } from './gallery-interactive';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('gallery') };
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="border-rule scroll-mt-24 border-t py-10">
      <h2 className="t-title mb-6">{title}</h2>
      {children}
    </section>
  );
}

const statuses: {
  status: ApplicationStatus;
  key:
    | 'statusDraft'
    | 'statusSubmitted'
    | 'statusUnderReview'
    | 'statusMoreInfo'
    | 'statusApproved'
    | 'statusRejected'
    | 'statusSuspended';
}[] = [
  { status: 'draft', key: 'statusDraft' },
  { status: 'submitted', key: 'statusSubmitted' },
  { status: 'underReview', key: 'statusUnderReview' },
  { status: 'moreInfo', key: 'statusMoreInfo' },
  { status: 'approved', key: 'statusApproved' },
  { status: 'rejected', key: 'statusRejected' },
  { status: 'suspended', key: 'statusSuspended' },
];

const swatches = [
  { color: 'var(--canvas)', key: 'swatchCanvas' },
  { color: 'var(--surface)', key: 'swatchSurface' },
  { color: 'var(--sunken)', key: 'swatchSunken' },
  { color: 'var(--ink)', key: 'swatchInk' },
  { color: 'var(--ink-muted)', key: 'swatchMuted' },
  { color: 'var(--accent)', key: 'swatchAccent' },
  { color: 'var(--gold)', key: 'swatchGold' },
  { color: 'var(--gold-text)', key: 'swatchGoldText' },
] as const;

const sampleProducts = [
  { name: 'productRing', sku: 'NJ-RNG-0142', grams: 11.66, price: 412000, stock: 3 },
  { name: 'productBangle', sku: 'NJ-BNG-0087', grams: 34.99, price: 28500, stock: 12 },
  { name: 'productEarrings', sku: 'NJ-EAR-0231', grams: 8.2, price: 289000, stock: 0 },
] as const;

const TOLA_GRAMS = 11.664;

export default async function DesignGalleryPage() {
  await connection();
  const [t, locale, jar, status] = await Promise.all([
    getTranslations('gallery'),
    getLocale(),
    cookies(),
    fetchApiStatus(process.env['API_INTERNAL_URL']),
  ]);
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value);

  const sections = [
    ['identity', t('sectionIdentity')],
    ['colour', t('sectionColour')],
    ['type', t('sectionType')],
    ['actions', t('sectionActions')],
    ['forms', t('sectionForms')],
    ['status', t('sectionStatus')],
    ['surfaces', t('sectionSurfaces')],
    ['navigation', t('sectionNavigation')],
    ['overlays', t('sectionOverlays')],
    ['data', t('sectionData')],
    ['states', t('sectionStates')],
    ['motion', t('sectionMotion')],
  ] as const;

  return (
    <>
      <SiteHeader theme={theme} />
      <main id="content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">
        <p className="eyebrow">{t('eyebrow')}</p>
        <h1 className="t-display mt-2">{t('title')}</h1>
        <p className="t-lead text-muted mt-4 max-w-2xl">{t('lead')}</p>

        <div className="mt-6 flex flex-wrap items-center gap-4">
          <LinkButton href="/design/dashboard">
            {t('openDashboard')}
            <ArrowRight aria-hidden className="mirror-rtl size-4" />
          </LinkButton>
          <p
            role="status"
            data-testid="api-status"
            data-state={status.state}
            className="t-small flex items-center gap-2"
          >
            <span className="text-muted">{t('apiStatus')}:</span>
            <Badge tone={status.state === 'connected' ? 'success' : 'danger'}>
              {status.state === 'connected' ? t('apiConnected') : t('apiUnavailable')}
            </Badge>
          </p>
        </div>

        <nav aria-label={t('contents')} className="mt-8">
          <ul className="t-small flex flex-wrap gap-x-4 gap-y-1">
            {sections.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} className="inline-flex min-h-6 items-center underline">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="mt-10">
          <Section id="identity" title={t('sectionIdentity')}>
            <div className="grid items-center gap-6 sm:grid-cols-3">
              <Case className="flex items-center justify-center p-10">
                <Hallmark className="size-20" />
              </Case>
              <Case className="flex items-center justify-center p-10">
                <span className="t-title">{(await getTranslations('brand'))('name')}</span>
              </Case>
              <Case className="flex items-center justify-center p-6">
                <Rosette className="size-32" />
              </Case>
            </div>
          </Section>

          <Section id="colour" title={t('sectionColour')}>
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {swatches.map(({ color, key }) => (
                <li key={key} className="flex flex-col gap-2">
                  <span
                    aria-hidden
                    className="border-rule block h-20 rounded-[2px] border"
                    style={{ background: color }}
                  />
                  <span className="t-small">{t(key)}</span>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="type" title={t('sectionType')}>
            <div className="flex flex-col gap-4">
              <p className="t-display">{t('typeDisplay')}</p>
              <p className="t-title">{t('typeTitle')}</p>
              <p className="t-heading">{t('typeHeading')}</p>
              <Ornament className="max-w-md" />
              <p className="t-lead max-w-2xl">{t('typeLead')}</p>
              <p className="max-w-2xl">{t('typeBody')}</p>
              <p className="t-small text-muted max-w-2xl">{t('typeSmall')}</p>
            </div>
          </Section>

          <Section id="actions" title={t('sectionActions')}>
            <div className="flex flex-wrap items-center gap-3">
              <Button>{t('buttonPrimary')}</Button>
              <Button variant="secondary">{t('buttonSecondary')}</Button>
              <Button variant="ghost">{t('buttonGhost')}</Button>
              <Button variant="danger">{t('buttonDanger')}</Button>
              <Button disabled>{t('buttonDisabled')}</Button>
              <Button loading>{t('buttonLoading')}</Button>
              <Button size="sm" variant="secondary">
                {t('buttonSmall')}
              </Button>
            </div>
          </Section>

          <Section id="forms" title={t('sectionForms')}>
            <form className="grid max-w-4xl gap-6 md:grid-cols-2">
              <TextField
                label={t('formStoreName')}
                hint={t('formStoreNameHint')}
                defaultValue={t('formStoreNameValue')}
                required
              />
              <TextField
                label={t('formPhone')}
                type="tel"
                dir="ltr"
                defaultValue="0300 12"
                error={t('formPhoneError')}
              />
              <SelectField label={t('formStoreType')} defaultValue="fine">
                <option value="fine">{t('storeFine')}</option>
                <option value="artificial">{t('storeArtificial')}</option>
                <option value="artifacts">{t('storeArtifacts')}</option>
              </SelectField>
              <TextareaField label={t('formDescription')} hint={t('formDescriptionHint')} />
              <RadioGroup
                legend={t('formPurity')}
                name="purity"
                defaultValue="22"
                options={[
                  { value: '24', label: t('formPurity24') },
                  { value: '22', label: t('formPurity22') },
                  { value: '18', label: t('formPurity18') },
                ]}
              />
              <div className="flex flex-col gap-1">
                <Checkbox label={t('formHallmark')} defaultChecked />
                <Checkbox label={t('formTerms')} />
                <Switch label={t('formPublish')} defaultChecked />
              </div>
            </form>
          </Section>

          <Section id="status" title={t('sectionStatus')}>
            <div className="flex flex-wrap gap-2">
              {statuses.map(({ status: value, key }) => (
                <StatusBadge key={value} status={value}>
                  {t(key)}
                </StatusBadge>
              ))}
            </div>
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <Alert tone="info" title={t('alertInfoTitle')}>
                {t('alertInfoBody')}
              </Alert>
              <Alert tone="success" title={t('alertSuccessTitle')}>
                {t('alertSuccessBody')}
              </Alert>
              <Alert tone="warning" title={t('alertWarningTitle')}>
                {t('alertWarningBody')}
              </Alert>
              <Alert tone="danger" title={t('alertDangerTitle')}>
                {t('alertDangerBody')}
              </Alert>
            </div>
          </Section>

          <Section id="surfaces" title={t('sectionSurfaces')}>
            <div className="grid gap-5 md:grid-cols-3">
              {(['Fine', 'Artificial', 'Artifact'] as const).map((name) => (
                <Case key={name} sheen className="flex flex-col gap-2 p-8">
                  <h3 className="t-heading">{t(`case${name}Title`)}</h3>
                  <p className="text-muted">{t(`case${name}Body`)}</p>
                </Case>
              ))}
            </div>
          </Section>

          <Section id="navigation" title={t('sectionNavigation')}>
            <div className="flex flex-col gap-8">
              <InteractiveTabs />
              <Breadcrumbs
                label={t('breadcrumb')}
                items={[
                  { label: t('crumbProducts'), href: '#navigation' },
                  { label: t('crumbNecklaces'), href: '#navigation' },
                  { label: t('crumbItem') },
                ]}
              />
              <Stepper
                label={t('stepsLabel')}
                stateLabels={{
                  done: t('stepDone'),
                  current: t('stepCurrent'),
                  upcoming: t('stepUpcoming'),
                }}
                steps={[
                  { label: t('stepBusiness'), state: 'done' },
                  { label: t('stepDocuments'), state: 'current' },
                  { label: t('stepReview'), state: 'upcoming' },
                ]}
              />
              <nav aria-label={t('pagination')} className="flex flex-wrap items-center gap-3">
                <Button variant="secondary" size="sm" disabled>
                  {t('pagePrevious')}
                </Button>
                <span className="t-small">
                  {t('pageOf', { page: formatNumber(2, locale), total: formatNumber(8, locale) })}
                </span>
                <Button variant="secondary" size="sm">
                  {t('pageNext')}
                </Button>
              </nav>
            </div>
          </Section>

          <Section id="overlays" title={t('sectionOverlays')}>
            <Overlays />
          </Section>

          <Section id="data" title={t('sectionData')}>
            <DataTable caption={t('tableCaption')} scrollLabel={t('tableScrollLabel')}>
              <thead>
                <tr>
                  <Th>{t('tableProduct')}</Th>
                  <Th>{t('tableSku')}</Th>
                  <Th numeric>{t('tableWeight')}</Th>
                  <Th numeric>{t('tablePrice')}</Th>
                  <Th numeric>{t('tableStock')}</Th>
                </tr>
              </thead>
              <tbody>
                {sampleProducts.map((product) => (
                  <tr key={product.sku}>
                    <Td>{t(product.name)}</Td>
                    <Td>
                      <Figure>{product.sku}</Figure>
                    </Td>
                    <Td numeric>
                      <Figure>
                        {formatNumber(Number((product.grams / TOLA_GRAMS).toFixed(2)), locale)}
                      </Figure>{' '}
                      {t('unitTola')} (<Figure>{formatNumber(product.grams, locale)}</Figure>{' '}
                      {t('unitGram')})
                    </Td>
                    <Td numeric>
                      <Figure>{formatMoney(product.price, locale)}</Figure>
                    </Td>
                    <Td numeric>
                      <Figure>{formatNumber(product.stock, locale)}</Figure>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <p className="t-small text-muted mt-4">{t('ibanLabel')}</p>
            <p>
              <Figure>PK36 SCBL 0000 0011 2345 6702</Figure>
            </p>
          </Section>

          <Section id="states" title={t('sectionStates')}>
            <div className="grid gap-5 md:grid-cols-3">
              <LoadingRows label={t('skeletonLabel')} />
              <EmptyState
                icon={PackageOpen}
                title={t('emptyTitle')}
                body={t('emptyBody')}
                action={<Button size="sm">{t('emptyAction')}</Button>}
              />
              <ErrorState
                title={t('errorStateTitle')}
                body={t('errorStateBody')}
                action={
                  <Button size="sm" variant="secondary">
                    {(await getTranslations('errors'))('tryAgain')}
                  </Button>
                }
              />
            </div>
          </Section>

          <Section id="motion" title={t('sectionMotion')}>
            <MotionDemo />
          </Section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
