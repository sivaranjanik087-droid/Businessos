import { SetMetadata } from '@nestjs/common';

import type { OrgRole } from '@prisma/client';

export const ROLES_KEY = 'minimumRoles';

/**
 * Restricts a route to the given organization roles. The role is always read
 * from the fresh membership row in the request context — never from the JWT —
 * so demotions take effect immediately.
 */
export const Roles = (...roles: OrgRole[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);
