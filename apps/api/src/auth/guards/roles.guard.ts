import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { getTenantContext } from '../../tenancy/tenant-context';
import { ROLES_KEY } from '../decorators/roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<
      import('@prisma/client').OrgRole[]
    >(ROLES_KEY, [context.getHandler(), context.getClass()]);

    if (!required || required.length === 0) return true;

    const ctx = getTenantContext();
    if (!ctx) return false; // unauthenticated → auth guard already handles

    if (!required.includes(ctx.role)) {
      throw new ForbiddenException(
        `Requires one of: ${required.join(', ')}`,
      );
    }
    return true;
  }
}
