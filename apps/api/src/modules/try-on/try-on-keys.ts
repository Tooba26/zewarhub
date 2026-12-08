export const tryOnQuarantineKey = (storeId: string, productId: string) =>
  `try-on/${storeId}/${productId}`;
export const tryOnKey = (storeId: string, productId: string) =>
  `try-on/${storeId}/${productId}/cutout.webp`;
export const TRY_ON_TYPE = 'image/webp';
/** How long a link to a try-on image works. */
export const TRY_ON_VIEW_SECONDS = 60 * 60;
