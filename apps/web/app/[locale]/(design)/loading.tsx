// Lives inside a route group on purpose. At the [locale] level it would start the response before
// the catch-all route could report "not found", and unknown pages would return HTTP 200.
import { useTranslations } from 'next-intl';
import { LoadingRows, Skeleton } from '@/components/ui/feedback';

// A plain container: the page streamed in next brings the one and only <main>.
export default function Loading() {
  const t = useTranslations('errors');
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-16">
      <Skeleton className="h-12 w-2/3" />
      <LoadingRows label={t('loading')} />
    </div>
  );
}
