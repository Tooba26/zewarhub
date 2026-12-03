'use client';

import { Heart } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/auth/form-error';
import { useApiAction } from '@/components/auth/use-api-action';
import { Button } from '@/components/ui/button';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { ApiError, apiRequest } from '@/lib/api-client';

/**
 * Saves the piece to the visitor's account. Someone not signed in is sent to sign in and brought
 * back here, so the page itself never needs to know who is looking.
 */
export function SaveButton({ storeId, productId }: { storeId: string; productId: string }) {
  const t = useTranslations('storefront');
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const { pending, error, setError, run } = useApiAction();
  const [saved, setSaved] = useState(false);

  async function save() {
    const done = await run(async () => {
      try {
        await apiRequest('/v1/me/wishlist', { body: { storeId, productId } });
        return true;
      } catch (caught) {
        if (caught instanceof ApiError && caught.code === 'UNAUTHENTICATED') {
          router.push(`/sign-in?next=${encodeURIComponent(`/${locale}${pathname}`)}`);
          return false;
        }
        throw caught;
      }
    });
    if (done) setSaved(true);
    else if (done === false) setError(null);
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant={saved ? 'secondary' : 'glass'}
        loading={pending}
        disabled={saved}
        aria-pressed={saved}
        onClick={() => void save()}
      >
        <Heart aria-hidden className={saved ? 'size-4 fill-current' : 'size-4'} />
        {saved ? t('savedPiece') : t('save')}
      </Button>
      {saved ? (
        <Link href="/account/wishlist" className="hl link px-1">
          {t('viewSaved')}
        </Link>
      ) : null}
      <FormError code={error} />
    </div>
  );
}
