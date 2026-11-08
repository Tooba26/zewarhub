import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export const IS_PUBLIC_KEY = 'zewarhub:isPublic';
export const IS_AUTHENTICATED_KEY = 'zewarhub:isAuthenticated';

/**
 * Declares a route as intentionally open to anyone. Every route must carry an explicit access
 * declaration, and public routes are also listed in the route-access test for review.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Any signed-in user with a verified email. Store and platform permissions build on this. */
export const Authenticated = () => SetMetadata(IS_AUTHENTICATED_KEY, true);

export interface Principal {
  userId: string;
  sessionId: string;
  email: string;
  name: string;
  platformRole: 'NONE' | 'REVIEWER' | 'ADMIN';
  twoFactorEnabled: boolean;
  /** When the user last proved who they are, for step-up checks on sensitive actions. */
  authenticatedAt: Date;
}

export type AuthenticatedRequest = Request & { principal?: Principal };

/** The signed-in user. Only valid on routes guarded by `@Authenticated()` or a permission. */
export const CurrentPrincipal = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const principal = context.switchToHttp().getRequest<AuthenticatedRequest>().principal;
  if (!principal) throw new Error('CurrentPrincipal used on a route without authentication');
  return principal;
});
