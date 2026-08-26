import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

import { tenantExtension } from '../tenancy/tenant.extension';

/**
 * The tenant-scoped client surface: every access to a TENANT_MODELS model is
 * auto-filtered/forced into the caller's organization via the extension.
 */
export type TenantPrismaClient = PrismaService['tenant'];

/** Injection token for the org-scoped client (same underlying connection). */
export const TENANT_DB = 'TENANT_DB';

/**
 * Single Prisma client instance for the whole API.
 *
 * Two deliberate surfaces:
 * - `tenant`  → business modules; row-level tenancy enforced by extension.
 * - base      → auth/global models only (users, refresh tokens) and system
 *               operations that explicitly pass organizationId themselves.
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  /** Org-scoped client — reads the AsyncLocalStorage context per query. */
  readonly tenant = this.$extends(tenantExtension);

  async onModuleInit(): Promise<void> {
    // An unreachable database must not prevent the process from serving:
    // /health degrades instead (see HealthService). This keeps liveness
    // probes meaningful and lets the API start before Postgres does.
    try {
      await this.$connect();
    } catch (error) {
      this.logger.warn(
        `Database not reachable at startup: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
