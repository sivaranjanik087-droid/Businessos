import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { getTenantContext } from '../../tenancy/tenant-context';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Global authentication guard. Routes are protected unless marked @Public.
 * The actual identity resolution happens in TenantContextMiddleware (which
 * wraps the whole downstream pipeline in the AsyncLocalStorage scope); this
 * guard only enforces presence.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    if (getTenantContext() === undefined) {
      // Explicit 401 (a bare `false` would surface as 403).
      throw new UnauthorizedException('Authentication required');
    }
    return true;
  }
}
