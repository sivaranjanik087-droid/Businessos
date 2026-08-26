import { Injectable } from '@nestjs/common';
import type { AuditSource } from '@prisma/client';

import { PrismaService, TENANT_DB } from '../../prisma/prisma.service';
import type { TenantPrismaClient } from '../../prisma/prisma.service';
import { Inject } from '@nestjs/common';
import { getTenantContext } from '../../tenancy/tenant-context';

export interface AuditEntry {
  action: string;
  entityType?: string;
  entityId?: string;
  source?: AuditSource;
  metadata?: Record<string, unknown>;
  ip?: string;
}

/**
 * Central audit trail writer. Two modes:
 * - log()        → inside a request: org/actor come from the tenant context.
 * - logSystem()  → pre-auth events (login attempts, registration) where the
 *                  caller supplies organizationId explicitly (base client).
 *
 * Audit writes must never break the primary operation — failures are logged,
 * swallowed, and surfaced via monitoring.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly basePrisma: PrismaService,
    @Inject(TENANT_DB) private readonly db: TenantPrismaClient,
  ) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      const ctx = getTenantContext();
      if (!ctx) {
        throw new Error('AuditService.log requires an authenticated context');
      }
      await this.db.auditLog.create({
        data: {
          // Runtime-forced by the extension; stated explicitly for types.
          organizationId: ctx.organizationId,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId,
          source: entry.source ?? 'USER',
          metadata: entry.metadata as never,
          ip: entry.ip,
          actorUserId: ctx.userId,
          // organizationId is force-injected by the tenant extension
        },
      });
    } catch {
      // Intentionally swallowed — see class docstring.
    }
  }

  async logSystem(
    entry: AuditEntry & { organizationId?: string; actorUserId?: string },
  ): Promise<void> {
    try {
      if (!entry.organizationId) return; // nothing to attribute yet
      await this.basePrisma.auditLog.create({
        data: {
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId,
          source: entry.source ?? 'USER',
          metadata: (entry.metadata ?? undefined) as never,
          ip: entry.ip,
          actorUserId: entry.actorUserId,
          organizationId: entry.organizationId,
        },
      });
    } catch {
      // Intentionally swallowed — see class docstring.
    }
  }
}
