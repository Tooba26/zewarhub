import { createHash } from 'node:crypto';

/** Where the browser's upload lands, before it has been checked. */
export const outfitQuarantineKey = (outfitId: string) => `outfits/${outfitId}`;
/** The re-encoded photo, in private storage. */
export const outfitPhotoKey = (outfitId: string) => `outfits/${outfitId}/photo.webp`;

/** Only the hash of a browser's key is ever stored or put in a job. */
export const hashOutfitKey = (key: string) => createHash('sha256').update(key).digest('hex');

export interface OutfitOwner {
  userId?: string | undefined;
  guestKey?: string | undefined;
}
