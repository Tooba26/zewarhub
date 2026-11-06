import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'zewarhub:isPublic';

/**
 * Declares a route as intentionally open to anyone. Every route must carry an explicit access
 * declaration. M2 adds `@RequirePermission()` next to this.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
