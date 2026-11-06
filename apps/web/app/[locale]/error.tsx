'use client';

import { CircleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

export default function ErrorPage({ reset }: { reset: () => void }) {
  const t = useTranslations('errors');
  return (
    <main
      id="content"
      className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center"
    >
      <CircleAlert aria-hidden className="text-danger size-10" />
      <h1 className="t-title">{t('errorTitle')}</h1>
      <p role="alert" className="text-muted">
        {t('errorBody')}
      </p>
      <Button onClick={reset}>{t('tryAgain')}</Button>
    </main>
  );
}
