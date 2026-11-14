'use client';

import type { PublicMedia } from '@zewarhub/contracts';
import { Play, Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Badge } from '@/components/ui/feedback';
import { cn } from '@/lib/cn';

/**
 * Photos and videos with thumbnails. Each item shows the seller's own AI disclosure, because
 * buyers deserve to know when a picture was made or changed with AI.
 */
export function Gallery({
  media,
  title,
  locale,
}: {
  media: PublicMedia[];
  title: string;
  locale: string;
}) {
  const t = useTranslations('storefront');
  const [index, setIndex] = useState(0);
  const current = media[index] ?? media[0];
  if (!current) return null;
  const alt = (m: PublicMedia) => (locale === 'ur' ? m.altUr : m.altEn) ?? title;

  return (
    <div className="flex flex-col gap-3">
      <figure className="velvet case relative overflow-hidden p-0">
        {current.kind === 'VIDEO' ? (
          <video
            key={current.id}
            src={current.url}
            poster={current.thumbUrl ?? undefined}
            controls
            playsInline
            preload="metadata"
            className="aspect-square w-full bg-black object-contain"
          >
            <track kind="captions" />
          </video>
        ) : (
          // Signed storage links change every half hour, so the image optimiser cannot cache them.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={current.url} alt={alt(current)} className="aspect-square w-full object-cover" />
        )}
        {current.aiDisclosure !== 'NOT_AI' ? (
          <figcaption className="absolute start-3 top-3">
            <Badge tone="info" icon={Sparkles}>
              {t(`ai.${current.aiDisclosure}`)}
            </Badge>
          </figcaption>
        ) : null}
      </figure>
      {media.length > 1 ? (
        <ul className="flex flex-wrap gap-2" aria-label={t('galleryLabel')}>
          {media.map((m, i) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => {
                  setIndex(i);
                }}
                aria-current={i === index ? 'true' : undefined}
                aria-label={t('showItem', { n: i + 1, total: media.length })}
                className={cn(
                  'hl relative block size-16 overflow-hidden rounded-xl border-2',
                  i === index ? 'border-gold' : 'border-transparent',
                )}
              >
                {m.thumbUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.thumbUrl} alt="" className="size-full object-cover" />
                ) : (
                  <span className="bg-sunken block size-full" />
                )}
                {m.kind === 'VIDEO' ? (
                  <Play
                    aria-hidden
                    className="absolute inset-0 m-auto size-5 text-white drop-shadow"
                  />
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
