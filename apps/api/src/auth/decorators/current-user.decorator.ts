import { SetMetadata } from '@nestjs/common';
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

import { getTenantContext } from '../../tenancy/tenant-context';

/** Parameter decorator: injects the current tenant context into a handler. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, _ctx: ExecutionContext) => {
    return getTenantContext();
  },
);

/** Metadata key for skipping audit logging on specific routes. */
export const SKIP_AUDIT_KEY = 'skipAudit';
export function SkipAudit(): MethodDecorator {
  return SetMetadata(SKIP_AUDIT_KEY, true);
}
