import { AsyncLocalStorage } from 'node:async_hooks';

import type { OrgRole } from '@prisma/client';

export interface TenantContext {
  userId: string;
  organizationId: string;
  role: OrgRole;
}

const als = new AsyncLocalStorage<TenantContext>();

/**
 * Runs `fn` with a tenant context bound to its entire async call tree.
 * The global TenantContextMiddleware wraps every request in this so that any
 * service — however deep — can resolve "who is acting, on behalf of which org".
 */
export function runWithTenantContext<T>(
  context: TenantContext,
  fn: () => T,
): T {
  return als.run(context, fn);
}

/** Current context, or undefined for anonymous/system code paths. */
export function getTenantContext(): TenantContext | undefined {
  return als.getStore();
}

/** Like {@link getTenantContext} but throws when no authenticated context exists. */
export function requireTenantContext(): TenantContext {
  const ctx = als.getStore();
  if (!ctx) {
    throw new Error(
      'Tenant context required: called outside an authenticated request scope.',
    );
  }
  return ctx;
}
