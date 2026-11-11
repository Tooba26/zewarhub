import type { ProductStatus, StoreType } from '@zewarhub/contracts';
import { CircleCheck, CircleDashed, CirclePause, Archive, type LucideIcon } from 'lucide-react';
import type { Gem } from '@/components/ui/content';
import type { Tone } from '@/components/ui/feedback';
import type { ArtKind } from './sample-data';

/** Drawn stand-ins for photographs until media arrives in M7, chosen by category. */
const CATEGORY_ART: Record<string, ArtKind> = {
  rings: 'ring',
  'bangles-bracelets': 'bangle',
  earrings: 'jhumka',
  necklaces: 'choker',
  sets: 'choker',
  'pendants-lockets': 'necklace',
  chains: 'necklace',
};

export const TYPE_ART: Record<StoreType, ArtKind> = {
  FINE_JEWELLERY: 'choker',
  ARTIFICIAL_JEWELLERY: 'jhumka',
  HANDMADE_ART: 'necklace',
};

export function artFor(type: StoreType, categorySlug: string | undefined): ArtKind {
  return (categorySlug ? CATEGORY_ART[categorySlug] : undefined) ?? TYPE_ART[type];
}

export const TYPE_GEM: Record<StoreType, Gem> = {
  FINE_JEWELLERY: 'gold',
  ARTIFICIAL_JEWELLERY: 'rose',
  HANDMADE_ART: 'jade',
};

export const PRODUCT_STATUS_STYLE: Record<ProductStatus, { tone: Tone; icon: LucideIcon }> = {
  DRAFT: { tone: 'neutral', icon: CircleDashed },
  PUBLISHED: { tone: 'success', icon: CircleCheck },
  UNPUBLISHED: { tone: 'warning', icon: CirclePause },
  ARCHIVED: { tone: 'neutral', icon: Archive },
};

/**
 * Sellers type rupees and grams; the API stores paisa and milligrams. Parsing is strict, so a
 * typo becomes an error the seller sees, never a silently wrong price.
 */
export function rupeesToPaisa(text: string): number | null {
  const clean = text.replace(/[,\s]/g, '');
  if (clean === '') return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

export const paisaToRupees = (paisa: number) =>
  paisa === 0 ? '' : (paisa / 100).toFixed(paisa % 100 === 0 ? 0 : 2);

export function gramsToMg(text: string): number | null | undefined {
  const clean = text.replace(/\s/g, '');
  if (clean === '') return null;
  if (!/^\d+(\.\d{1,3})?$/.test(clean)) return undefined;
  return Math.round(Number(clean) * 1000);
}

export const mgToGramsText = (mg: number | null) =>
  mg === null ? '' : String(Number((mg / 1000).toFixed(3)));

export function caratsToPoints(text: string): number | null | undefined {
  const clean = text.replace(/\s/g, '');
  if (clean === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return undefined;
  return Math.round(Number(clean) * 100);
}

export const pointsToCaratsText = (points: number | null) =>
  points === null ? '' : String(Number((points / 100).toFixed(2)));
