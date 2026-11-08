'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Reveal } from '@/components/motion/motion';
import { Button } from '@/components/ui/button';
import { Case } from '@/components/ui/content';
import { Dialog, Tabs, ToastButton, ToastProvider } from '@/components/ui/interactive';

export function InteractiveTabs() {
  const t = useTranslations('gallery');
  return (
    <Tabs
      label={t('sectionNavigation')}
      tabs={[
        { id: 'details', label: t('tabDetails'), content: <p>{t('tabDetailsBody')}</p> },
        { id: 'media', label: t('tabMedia'), content: <p>{t('tabMediaBody')}</p> },
        { id: 'pricing', label: t('tabPricing'), content: <p>{t('tabPricingBody')}</p> },
      ]}
    />
  );
}

export function Overlays() {
  const t = useTranslations('gallery');
  const common = useTranslations('common');
  return (
    <ToastProvider label={t('notices')} closeLabel={common('close')}>
      <div className="flex flex-wrap gap-3">
        <Dialog
          openLabel={t('dialogOpen')}
          title={t('dialogTitle')}
          body={t('dialogBody')}
          confirmLabel={t('dialogConfirm')}
          cancelLabel={t('dialogCancel')}
          closeLabel={common('close')}
        />
        <ToastButton label={t('toastOpen')} message={t('toastMessage')} />
      </div>
    </ToastProvider>
  );
}

export function MotionDemo() {
  const t = useTranslations('gallery');
  const [run, setRun] = useState(0);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted max-w-2xl">{t('motionBody')}</p>
      <div key={run} className="grid gap-4 sm:grid-cols-2">
        <Reveal>
          <Case>{t('motionReveal')}</Case>
        </Reveal>
        <Reveal from="start" index={1}>
          <Case>{t('motionFromStart')}</Case>
        </Reveal>
      </div>
      <div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setRun((current) => current + 1);
          }}
        >
          {t('motionReplay')}
        </Button>
      </div>
    </div>
  );
}
