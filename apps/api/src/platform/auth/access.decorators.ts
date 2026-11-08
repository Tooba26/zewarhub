import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Permission, PlatformRole, StoreRole } from '@zewarhub/contracts';
import type { Request } from 'express';

export const IS_PUBLIC_KEY = 'zewarhub:isPublic';
export const IS_AUTHENTICATED_KEY = 'zewarhub:isAuthenticated';
export const PERMISSION_KEY = 'zewarhub:permission';
export const PLATFORM_ROLE_KEY = 'zewarhub:platformRole';

/**
 * Declares a route as intentionally open to anyone. Every route must carry an explicit access
 * declaration, and public routes are also listed in the route-access test for review.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Any signed-in user with a verified email. */
export const Authenticated = () => SetMetadata(IS_AUTHENTICATED_KEY, true);

/**
 * A member of the store named by the route's `:storeId`, whose role allows this permission. Anyone
 * else gets 404, so a store's existence is not revealed to outsiders.
 */
export const RequirePermission = (permission: Permission) =>
  SetMetadata(PERMISSION_KEY, permission);

/** Platform staff at this level or above, who must also have two-step verification turned on. */
export const RequirePlatformRole = (role: Exclude<PlatformRole, 'NONE'>) =>
  SetMetadata(PLATFORM_ROLE_KEY, role);

export interface Principal {
  userId: string;
  sessionId: string;
  email: string;
  name: string;
  locale: 'en' | 'ur';
  platformRole: PlatformRole;
  twoFactorEnabled: boolean;
  phoneNumber: string | null;
  phoneNumberVerified: boolean;
  /** When the user last proved who they are, for step-up checks on sensitive actions. */
  authenticatedAt: Date;
}

export interface StoreAccess {
  storeId: string;
  role: StoreRole;
}

export type AuthenticatedRequest = Request & { principal?: Principal; storeAccess?: StoreAccess };

/** The signed-in user. Only valid on routes that require authentication. */
export const CurrentPrincipal = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const principal = context.switchToHttp().getRequest<AuthenticatedRequest>().principal;
  if (!principal) throw new Error('CurrentPrincipal used on a route without authentication');
  return principal;
});

/** The store and role the guard checked. Only valid on `@RequirePermission()` routes. */
export const CurrentStore = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const access = context.switchToHttp().getRequest<AuthenticatedRequest>().storeAccess;
  if (!access) throw new Error('CurrentStore used on a route without a store permission');
  return access;
});
