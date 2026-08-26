import { Prisma } from '@prisma/client';

import { getTenantContext } from './tenant-context';

/**
 * Models that carry organizationId and are therefore auto-scoped.
 * Any model NOT listed here (users, refresh tokens, …) is accessed through
 * the base PrismaService and must be handled explicitly by services.
 *
 * NOTE: nested writes (e.g. creating InvoiceLines inside an Invoice create)
 * are intentionally not auto-forced — services must create children in a
 * separate scoped call inside $transaction. See docs/security.md.
 */
export const TENANT_MODELS = new Set<string>([
  'OrganizationMember',
  'Invitation',
  'AuditLog',
  'Notification',
  'Insight',
  'AiConversation',
  'AiMessage',
  'PendingAiAction',
  'Customer',
  'Contact',
  'Lead',
  'Deal',
  'Activity',
  'Task',
  'Note',
  'FinancialCategory',
  'Invoice',
  'InvoiceLine',
  'Payment',
  'Expense',
  'Supplier',
  'Product',
  'Warehouse',
  'StockLevel',
  'StockMovement',
  'PurchaseOrder',
  'PurchaseOrderLine',
  'Department',
  'Employee',
  'JobOpening',
  'Candidate',
  'Application',
  'Ticket',
  'TicketComment',
]);

export class TenantContextRequiredError extends Error {
  constructor(model: string) {
    super(
      `Model "${model}" is tenant-scoped but no tenant context is present. ` +
        'Access it through the authenticated request pipeline or the base client.',
    );
    this.name = 'TenantContextRequiredError';
  }
}

/**
 * Merges `organizationId` into any where-clause shape without clobbering
 * caller filters: the caller's filter becomes an AND branch.
 */
export function scopeWhere(where: unknown, organizationId: string): object {
  const scoped = { organizationId };
  if (where !== undefined && where !== null) {
    if (
      typeof where === 'object' &&
      !Array.isArray(where) &&
      (where as { organizationId?: unknown }).organizationId === organizationId
    ) {
      return { ...(where as object), ...scoped };
    }
    return { AND: [where, scoped] };
  }
  return scoped;
}

/** Forces top-level organizationId onto create/update payloads. */
export function forceOrgId(data: unknown, organizationId: string): unknown {
  if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
    return { ...(data as object), organizationId };
  }
  if (Array.isArray(data)) {
    return data.map((item) => forceOrgId(item, organizationId));
  }
  return data;
}

interface QueryArgs {
  data?: unknown;
  where?: unknown;
  [key: string]: unknown;
}

const READ_OR_WRITE_OPS = new Set([
  'update',
  'updateMany',
  'delete',
  'deleteMany',
  'findFirst',
  'findFirstOrThrow',
  'findUnique',
  'findUniqueOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
]);

const CREATE_OPS = new Set(['create', 'createMany', 'createManyAndReturn']);

/**
 * Ops whose `where` must remain a valid *unique* input. Wrapping in AND is a
 * type/validation error here; Prisma ≥4.5 instead allows extra scalar filters
 * alongside the unique field(s) — merged flat, org id always winning.
 */
const UNIQUE_TARGET_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'update',
  'delete',
  'upsert',
]);

/**
 * The Prisma client extension enforcing row-level tenancy:
 * every read/update/delete on a tenant model is filtered to the caller's
 * organization and every create is forced into it — even when the payload
 * claims a different organizationId.
 */
export const tenantExtension = Prisma.defineExtension((client) =>
  client.$extends({
    name: 'tenantScope',
    query: {
      $allModels: {
        async $allOperations({ operation, model, args, query }) {
          const ctx = getTenantContext();

          if (!model || !TENANT_MODELS.has(model)) {
            return query(args);
          }

          if (!ctx?.organizationId) {
            throw new TenantContextRequiredError(model);
          }
          const orgId = ctx.organizationId;

          let queryArgs: QueryArgs = args ?? {};

          if (CREATE_OPS.has(operation)) {
            queryArgs = { ...queryArgs, data: forceOrgId(queryArgs.data, orgId) };
          } else if (UNIQUE_TARGET_OPS.has(operation)) {
            // Flat merge keeps the unique input valid; the spread order means
            // a caller-supplied organizationId can never override ours.
            queryArgs = {
              ...queryArgs,
              where: {
                ...((queryArgs.where as object | undefined) ?? {}),
                organizationId: orgId,
              },
            };
            if (operation === 'upsert') {
              queryArgs.create = forceOrgId(queryArgs.create, orgId);
            }
          } else if (READ_OR_WRITE_OPS.has(operation)) {
            queryArgs = { ...queryArgs, where: scopeWhere(queryArgs.where, orgId) };
          }

          // Loose internal shape → cast back to the callback's expected type.
          return query(queryArgs as typeof args);
        },
      },
    },
  }),
);
