import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { fromNodeHeaders } from 'better-auth/node';
import { AppException } from '../errors/app.exception.js';
import {
  IS_AUTHENTICATED_KEY,
  IS_PUBLIC_KEY,
  type AuthenticatedRequest,
  type Principal,
} from './access.decorators.js';
import type { Auth } from './auth.js';
import { InjectAuth } from './auth.tokens.js';

const PLATFORM_ROLES = new Set(['NONE', 'REVIEWER', 'ADMIN']);

/**
 * Global guard. A route with no access declaration is refused, so omission fails safe. Signed-in
 * routes resolve the session from the database on every request, so a revoked session stops
 * working at once.
 */
@Injectable()
export class DenyByDefaultGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectAuth() private readonly auth: Auth,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, targets) === true) {
      return true;
    }
    const needsSession =
      this.reflector.getAllAndOverride<boolean | undefined>(IS_AUTHENTICATED_KEY, targets) === true;
    if (!needsSession) {
      throw new AppException('UNAUTHENTICATED', 401, 'Authentication required');
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const result = await this.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!result) throw new AppException('UNAUTHENTICATED', 401, 'Authentication required');

    const rawRole = (result.user as { platformRole?: unknown }).platformRole;
    const role = typeof rawRole === 'string' ? rawRole : 'NONE';
    const principal: Principal = {
      userId: result.user.id,
      sessionId: result.session.id,
      email: result.user.email,
      name: result.user.name,
      platformRole: (PLATFORM_ROLES.has(role) ? role : 'NONE') as Principal['platformRole'],
      twoFactorEnabled: Boolean((result.user as { twoFactorEnabled?: unknown }).twoFactorEnabled),
      authenticatedAt: result.session.createdAt,
    };
    request.principal = principal;
    return true;
  }
}
