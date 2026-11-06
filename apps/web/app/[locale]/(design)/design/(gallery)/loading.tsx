// Sits only on pages that wait for data and can never be missing. A loading screen above a page
// that can report "not found" starts the response early, and that page then returns HTTP 200.
import { useTranslations } from 'next-intl';
import { LoadingRows, Skeleton } from '@/components/ui/feedback';

// A plain container: the page streamed in next brings the one and only <main>.
export default function Loading() {
  const t = useTranslations('errors');
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-12 w-2/3" />
      <LoadingRows label={t('loading')} />
    </div>
  );
}
