/* eslint-disable @typescript-eslint/no-explicit-any */
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InsightCategory, InsightSeverity } from '@prisma/client';

import { TENANT_DB } from '../../prisma/prisma.service';
import type { TenantPrismaClient } from '../../prisma/prisma.service';
import { requireTenantContext } from '../../tenancy/tenant-context';
import { tenantCreateData } from '../../common/prisma-input';

const log = new Logger('InsightEngine');

type InsightInput = {
  category: InsightCategory;
  severity: InsightSeverity;
  title: string;
  explanation: string;
  recommendedAction?: string;
  affectedEntityType?: string;
  affectedEntityId?: string;
  periodStart?: Date;
  periodEnd?: Date;
  data?: unknown;
};

/**
 * Deterministic insight engine — pure SQL/statistics, no LLM.
 * Runs against the tenant's own data and writes Insight rows.
 * Designed to be called periodically (cron, scheduled task) or on demand.
 */
@Injectable()
export class InsightEngine {
  constructor(@Inject(TENANT_DB) private readonly db: TenantPrismaClient) {}

  /** Run all insight detectors for the current tenant. */
  async run(): Promise<{ created: number; insights: InsightInput[] }> {
    const ctx = requireTenantContext();
    const detected = await this.detectAll();
    let created = 0;
    for (const insight of detected) {
      // Deduplicate: skip if same title+category already exists unacknowledged in last 24h
      const recent = await this.db.insight.findFirst({
        where: {
          organizationId: ctx.organizationId,
          category: insight.category,
          title: insight.title,
          acknowledgedAt: null,
          createdAt: { gte: new Date(Date.now() - 86_400_000) },
        },
        select: { id: true },
      });
      if (!recent) {
        await this.db.insight.create({
          data: tenantCreateData({
            ...insight,
            periodStart: insight.periodStart,
            periodEnd: insight.periodEnd,
            data: insight.data as any,
          }),
        });
        created++;
      }
    }
    log.log(`Insight engine: ${created} new insights created`);
    return { created, insights: detected };
  }

  private async detectAll(): Promise<InsightInput[]> {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const results = await Promise.all([
      this.detectRevenueDrop(monthStart, prevMonthStart, now),
      this.detectHighAR(),
      this.detectLowStock(),
      this.detectSLABreaches(),
      this.detectHighEmployeeTurnover(),
    ]);
    return results.flat();
  }

  /** Revenue dropped >15% month-over-month. */
  private async detectRevenueDrop(monthStart: Date, prevMonthStart: Date, now: Date): Promise<InsightInput[]> {
    const [thisMonth, lastMonth] = await Promise.all([
      this.db.invoice.aggregate({
        where: {
          status: { in: ['PAID', 'PARTIALLY_PAID'] },
          issueDate: { gte: monthStart, lte: now },
        },
        _sum: { total: true },
      }),
      this.db.invoice.aggregate({
        where: {
          status: { in: ['PAID', 'PARTIALLY_PAID'] },
          issueDate: { gte: prevMonthStart, lt: monthStart },
        },
        _sum: { total: true },
      }),
    ]);
    const current = Number(thisMonth._sum.total ?? 0);
    const previous = Number(lastMonth._sum.total ?? 0);
    if (previous === 0) return [];
    const dropPct = ((previous - current) / previous) * 100;
    if (dropPct < 15) return [];
    return [
      {
        category: InsightCategory.REVENUE,
        severity: dropPct > 30 ? InsightSeverity.CRITICAL : InsightSeverity.WARNING,
        title: `Revenue dropped ${Math.round(dropPct)}% month-over-month`,
        explanation: `Month-to-date revenue is ${current.toLocaleString()} vs ${previous.toLocaleString()} last month.`,
        recommendedAction: 'Review recent deal outcomes and sales pipeline for bottlenecks.',
        periodStart: monthStart,
        periodEnd: now,
        data: { current, previous, dropPct: Math.round(dropPct) },
      },
    ];
  }

  /** Outstanding AR > 30% of total invoiced. */
  private async detectHighAR(): Promise<InsightInput[]> {
    const [sent, paid] = await Promise.all([
      this.db.invoice.aggregate({
        where: { status: { in: ['SENT', 'PARTIALLY_PAID'] } },
        _sum: { total: true, amountPaid: true },
      }),
      this.db.invoice.aggregate({
        where: { status: { in: ['PAID', 'PARTIALLY_PAID'] } },
        _sum: { total: true },
      }),
    ]);
    const openBilled = Number(sent._sum.total ?? 0) - Number(sent._sum.amountPaid ?? 0);
    const totalRevenue = Number(paid._sum.total ?? 0);
    if (totalRevenue === 0 || openBilled / totalRevenue <= 0.3) return [];
    return [
      {
        category: InsightCategory.CASH_FLOW,
        severity: InsightSeverity.WARNING,
        title: 'Accounts receivable exceeds 30% of revenue',
        explanation: `Outstanding AR is ${openBilled.toLocaleString()} against total invoiced revenue of ${totalRevenue.toLocaleString()}.`,
        recommendedAction: 'Follow up on overdue invoices and consider tightening payment terms.',
        data: { openBilled, totalRevenue, ratio: Math.round((openBilled / totalRevenue) * 100) },
      },
    ];
  }

  /** Products below reorder point. */
  private async detectLowStock(): Promise<InsightInput[]> {
    const levels = await this.db.stockLevel.findMany({
      where: { quantity: { gt: 0 } },
      select: {
        quantity: true,
        reorderPoint: true,
        product: { select: { id: true, name: true, sku: true, reorderPoint: true } },
      },
    });
    const low = levels.filter((l: any) => l.quantity <= (l.reorderPoint ?? l.product.reorderPoint));
    if (low.length === 0) return [];
    return [
      {
        category: InsightCategory.INVENTORY,
        severity: low.length > 5 ? InsightSeverity.CRITICAL : InsightSeverity.WARNING,
        title: `${low.length} product(s) below reorder point`,
        explanation: `Products below threshold: ${low.map((l: any) => `${l.product.name} (${l.quantity} left)`).join(', ')}`,
        recommendedAction: 'Raise purchase orders for affected products.',
        data: low.map((l: any) => ({ productId: l.product.id, sku: l.product.sku, quantity: l.quantity })),
      },
    ];
  }

  /** SLA breaches in support. */
  private async detectSLABreaches(): Promise<InsightInput[]> {
    const breached = await this.db.ticket.count({
      where: {
        resolvedAt: null,
        status: { notIn: ['CLOSED'] as any },
        slaDueAt: { lt: new Date() },
      },
    });
    if (breached === 0) return [];
    return [
      {
        category: InsightCategory.SUPPORT,
        severity: breached > 5 ? InsightSeverity.CRITICAL : InsightSeverity.WARNING,
        title: `${breached} ticket(s) past SLA deadline`,
        explanation: `${breached} open support tickets have exceeded their SLA due date.`,
        recommendedAction: 'Prioritize these tickets and assign additional agents if needed.',
        data: { breachedCount: breached },
      },
    ];
  }

  /** Employee turnover >10% in last 90 days. */
  private async detectHighEmployeeTurnover(): Promise<InsightInput[]> {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);
    const [departed, total] = await Promise.all([
      this.db.employee.count({
        where: { status: 'TERMINATED' as any, updatedAt: { gte: cutoff } },
      }),
      this.db.employee.count({ where: { status: 'ACTIVE' } }),
    ]);
    if (total === 0 || departed / total <= 0.1) return [];
    return [
      {
        category: InsightCategory.HR,
        severity: InsightSeverity.WARNING,
        title: `${departed} employee(s) departed in last 90 days (${Math.round((departed / total) * 100)}% turnover)`,
        explanation: `Active headcount is ${total}; ${departed} have left recently.`,
        recommendedAction: 'Review exit interview data and address retention concerns.',
        data: { departed, total, turnoverPct: Math.round((departed / total) * 100) },
      },
    ];
  }
}
