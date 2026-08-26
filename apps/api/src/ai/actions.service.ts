/* eslint-disable @typescript-eslint/no-explicit-any */
import { Inject, Injectable, NotFoundException, BadRequestException } from '@nestjs/common';

import { TENANT_DB } from '../prisma/prisma.service';
import type { TenantPrismaClient } from '../prisma/prisma.service';
import { requireTenantContext } from '../tenancy/tenant-context';
import { tenantCreateData } from '../common/prisma-input';
import { AuditService } from '../common/audit/audit.service';
import { TOOL_MAP, type ToolContext } from './tools/ai-tools';

@Injectable()
export class AiActionsService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantPrismaClient,
    private readonly audit: AuditService,
  ) {}

  /** List pending actions for the org. */
  async list(status?: string) {
    const ctx = requireTenantContext();
    return this.db.pendingAiAction.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: (status ?? 'PENDING') as any,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        actionType: true,
        payload: true,
        status: true,
        createdAt: true,
        confirmedAt: true,
        executedAt: true,
        result: true,
      },
    });
  }

  /** Get a single pending action. */
  async get(id: string) {
    const ctx = requireTenantContext();
    const action = await this.db.pendingAiAction.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!action) throw new NotFoundException('Pending action not found');
    return action;
  }

  /** Confirm an action → ready for execution. */
  async confirm(id: string) {
    const action = await this.get(id);
    if (action.status !== 'PENDING') {
      throw new BadRequestException(`Action is ${action.status}, cannot confirm`);
    }
    return this.db.pendingAiAction.update({
      where: { id },
      data: { status: 'CONFIRMED', confirmedAt: new Date() },
    });
  }

  /** Reject an action. */
  async reject(id: string) {
    const action = await this.get(id);
    if (!['PENDING', 'CONFIRMED'].includes(action.status)) {
      throw new BadRequestException(`Action is ${action.status}, cannot reject`);
    }
    return this.db.pendingAiAction.update({
      where: { id },
      data: { status: 'REJECTED' },
    });
  }

  /** Execute a confirmed action through the tool executor. */
  async execute(id: string) {
    const action = await this.get(id);
    if (action.status !== 'CONFIRMED') {
      throw new BadRequestException(`Action must be CONFIRMED before execution (current: ${action.status})`);
    }

    const ctx = requireTenantContext();
    const toolCtx: ToolContext = {
      prisma: this.db,
      organizationId: ctx.organizationId,
      userId: ctx.userId,
    };

    const tool = TOOL_MAP[action.actionType];
    let result: unknown;
    if (!tool) {
      result = { error: `Unknown tool: ${action.actionType}` };
    } else {
      try {
        result = await tool.execute(toolCtx, action.payload as Record<string, unknown>);
      } catch (err: any) {
        result = { error: err.message };
      }
    }

    const updated = await this.db.pendingAiAction.update({
      where: { id },
      data: {
        status: 'EXECUTED',
        executedAt: new Date(),
        result: result as any,
      },
    });

    void this.audit.log({
      action: 'AI_ACTION_EXECUTED',
      entityType: 'PendingAiAction',
      entityId: id,
      metadata: { actionType: action.actionType, source: 'AI' },
    });

    return updated;
  }

  /** Create a proposed action (called by chat service or other modules). */
  async propose(actionType: string, payload: Record<string, unknown>) {
    const ctx = requireTenantContext();
    return this.db.pendingAiAction.create({
      data: tenantCreateData({
        proposedById: ctx.userId,
        actionType,
        payload: payload as any,
        expiresAt: new Date(Date.now() + 24 * 3600_000), // 24h expiry
      }),
    });
  }
}
