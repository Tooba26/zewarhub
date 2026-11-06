import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { Breadcrumbs, Stepper } from '@/components/ui/content';
import {
  Checkbox,
  RadioGroup,
  SelectField,
  Switch,
  TextareaField,
  TextField,
} from '@/components/ui/field';
import { InteractiveTabs, Overlays } from '../gallery-interactive';
import { Section } from '../section';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gallery');
  return { title: t('navComponents') };
}

export default async function ComponentsPage() {
  const t = await getTranslations('gallery');
  return (
    <>
      <h1 className="t-title mb-8">{t('navComponents')}</h1>

      <Section title={t('sectionActions')}>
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
        <div className="hero mt-5 flex flex-wrap items-center gap-3 rounded-xl p-6">
          <Button>{t('buttonPrimary')}</Button>
          <Button variant="glass">{t('buttonGlass')}</Button>
        </div>
      </Section>

      <Section title={t('sectionForms')}>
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

      <Section title={t('sectionNavigation')}>
        <div className="flex flex-col gap-8">
          <InteractiveTabs />
          <Breadcrumbs
            label={t('breadcrumb')}
            items={[
              { label: t('crumbProducts'), href: '/design/dashboard/products' },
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
        </div>
      </Section>

      <Section title={t('sectionOverlays')}>
        <Overlays />
      </Section>
    </>
  );
}
