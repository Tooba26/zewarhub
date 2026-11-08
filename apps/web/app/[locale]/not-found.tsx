import { useTranslations } from 'next-intl';
import { Hallmark } from '@/components/brand/brand';
import { LinkButton } from '@/components/ui/button';

export default function NotFound() {
  const t = useTranslations('errors');
  return (
    <main
      id="content"
      className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center"
    >
      <Hallmark className="size-12" />
      <h1 className="t-title">{t('notFoundTitle')}</h1>
      <p className="text-muted">{t('notFoundBody')}</p>
      <LinkButton href="/">{t('returnHome')}</LinkButton>
    </main>
  );
}
