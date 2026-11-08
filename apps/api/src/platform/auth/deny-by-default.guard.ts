import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { roleAllows, type Permission, type PlatformRole } from '@zewarhub/contracts';
import { fromNodeHeaders } from 'better-auth/node';
import { AppException } from '../errors/app.exception.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import {
  IS_AUTHENTICATED_KEY,
  IS_PUBLIC_KEY,
  PERMISSION_KEY,
  PLATFORM_ROLE_KEY,
  type AuthenticatedRequest,
  type Principal,
} from './access.decorators.js';
import type { Auth } from './auth.js';
import { InjectAuth } from './auth.tokens.js';

const PLATFORM_RANK: Record<PlatformRole, number> = { NONE: 0, REVIEWER: 1, ADMIN: 2 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

/**
 * Global guard. A route with no access declaration is refused, so omission fails safe. Sessions are
 * read from the database on every request, so a revoked session stops working at once.
 */
@Injectable()
export class DenyByDefaultGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectAuth() private readonly auth: Auth,
    private readonly tenantDb: TenantDb,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const read = (key: string): unknown => this.reflector.getAllAndOverride<unknown>(key, targets);

    if (read(IS_PUBLIC_KEY) === true) return true;
    const permission = read(PERMISSION_KEY) as Permission | undefined;
    const platformRole = read(PLATFORM_ROLE_KEY) as Exclude<PlatformRole, 'NONE'> | undefined;
    const authenticated = read(IS_AUTHENTICATED_KEY) === true;
    if (!permission && !platformRole && !authenticated) {
      throw new AppException('UNAUTHENTICATED', 401, 'Authentication required');
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const principal = await this.resolvePrincipal(request);
    request.principal = principal;

    if (platformRole) this.checkPlatformRole(principal, platformRole);
    if (permission) await this.checkStorePermission(request, principal, permission);
    return true;
  }

  private async resolvePrincipal(request: AuthenticatedRequest): Promise<Principal> {
    const result = await this.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!result) throw new AppException('UNAUTHENTICATED', 401, 'Authentication required');
    const user = result.user as typeof result.user & {
      platformRole?: unknown;
      twoFactorEnabled?: unknown;
      locale?: unknown;
      phoneNumber?: unknown;
      phoneNumberVerified?: unknown;
    };
    const role = typeof user.platformRole === 'string' ? user.platformRole : 'NONE';
    return {
      userId: user.id,
      sessionId: result.session.id,
      email: user.email,
      name: user.name,
      locale: user.locale === 'ur' ? 'ur' : 'en',
      platformRole: (role in PLATFORM_RANK ? role : 'NONE') as PlatformRole,
      twoFactorEnabled: user.twoFactorEnabled === true,
      phoneNumber: typeof user.phoneNumber === 'string' ? user.phoneNumber : null,
      phoneNumberVerified: user.phoneNumberVerified === true,
      authenticatedAt: result.session.createdAt,
    };
  }

  private checkPlatformRole(principal: Principal, required: Exclude<PlatformRole, 'NONE'>): void {
    if (PLATFORM_RANK[principal.platformRole] < PLATFORM_RANK[required]) {
      // Non-staff are not told that staff routes exist.
      throw notFound();
    }
    if (!principal.twoFactorEnabled) {
      throw new AppException(
        'TWO_FACTOR_REQUIRED',
        403,
        'Two-step verification required',
        'Platform staff must turn on two-step verification before using staff tools.',
      );
    }
  }

  private async checkStorePermission(
    request: AuthenticatedRequest,
    principal: Principal,
    permission: Permission,
  ): Promise<void> {
    const storeId = request.params['storeId'];
    if (typeof storeId !== 'string' || !UUID.test(storeId)) throw notFound();

    const membership = await this.tenantDb.run({ userId: principal.userId }, (tx) =>
      tx.storeMembership.findUnique({
        where: { storeId_userId: { storeId, userId: principal.userId } },
        select: { role: true },
      }),
    );
    // Not a member: the same answer as a store that does not exist.
    if (!membership) throw notFound();
    const { role } = membership;
    if (!roleAllows(role, permission)) {
      throw new AppException('FORBIDDEN', 403, 'Not allowed', 'Your role does not allow this.');
    }
    request.storeAccess = { storeId, role };
  }
}
