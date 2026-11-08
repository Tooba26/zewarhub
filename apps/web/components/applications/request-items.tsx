import { CircleDot } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useItemLabel } from '@/components/applications/application-details';

/** The things a reviewer asked the seller to update, in plain words. */
export function RequestItems({ items }: { items: string[] }) {
  const t = useTranslations('application');
  const label = useItemLabel();
  if (items.length === 0) return null;
  return (
    <div>
      <p className="font-medium">{t('requestItems')}</p>
      <ul className="mt-1 flex flex-wrap gap-2">
        {items.map((item) => (
          <li
            key={item}
            className="bg-warning-soft text-warning t-small inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium"
          >
            <CircleDot aria-hidden className="size-3.5" />
            {label(item)}
          </li>
        ))}
      </ul>
    </div>
  );
}
