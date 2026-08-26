import { Inject, Injectable } from '@nestjs/common';
import { DealStage, InvoiceStatus } from '@prisma/client';

import { TENANT_DB } from '../prisma/prisma.service';
import type { TenantPrismaClient } from '../prisma/prisma.service';
import { requireTenantContext } from '../tenancy/tenant-context';

const OPEN_DEAL_STAGES: DealStage[] = [
  DealStage.LEAD,
  DealStage.QUALIFIED,
  DealStage.PROPOSAL,
  DealStage.NEGOTIATION,
];

/** Cross-domain rollups for the main dashboard. All queries are tenant-scoped. */
@Injectable()
export class AnalyticsService {
  constructor(@Inject(TENANT_DB) private readonly db: TenantPrismaClient) {}

  async dashboard() {
    const ctx = requireTenantContext();
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);

    const [
      pipelineByStage,
      wonThisMonth,
      lostThisMonth,
      revenueMtd,
      outstandingAr,
      expensesMtd,
      lowStockCount,
      headcount,
      openPositions,
      openTickets,
      slaBreachedTickets,
      insights,
    ] = await Promise.all([
      this.db.deal.groupBy({
        by: ['stage'],
        where: { stage: { in: OPEN_DEAL_STAGES as never[] } },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.db.deal.aggregate({
        where: { stage: DealStage.WON, closedAt: { gte: monthStart } },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.db.deal.aggregate({
        where: { stage: DealStage.LOST, closedAt: { gte: monthStart } },
        _count: { _all: true },
      }),
      this.db.invoice.aggregate({
        where: {
          status: { in: [InvoiceStatus.PAID, InvoiceStatus.PARTIALLY_PAID] as never[] },
          issueDate: { gte: monthStart },
        },
        _sum: { amountPaid: true },
      }),
      this.db.invoice.aggregate({
        where: { status: { in: [InvoiceStatus.SENT, InvoiceStatus.PARTIALLY_PAID] as never[] } },
        _sum: { total: true },
      }).then(async (sent) => {
        const paid = await this.db.invoice.aggregate({
          where: { status: InvoiceStatus.PARTIALLY_PAID as never },
          _sum: { amountPaid: true },
        });
        return {
          grossBilled: sent._sum.total ?? 0,
          collectedOnPartials: paid._sum.amountPaid ?? 0,
        };
      }),
      this.db.expense.aggregate({
        where: { incurredAt: { gte: monthStart } },
        _sum: { amount: true },
      }),
      this.db.stockLevel.findMany({
        where: { quantity: { gt: 0 } },
        select: {
          quantity: true,
          reorderPoint: true,
          product: { select: { reorderPoint: true } },
        },
      }).then((levels) =>
        levels.filter((l) => l.quantity <= (l.reorderPoint ?? l.product.reorderPoint)).length,
      ),
      this.db.employee.count({ where: { status: 'ACTIVE' } }),
      this.db.jobOpening.count({ where: { status: 'OPEN' } }),
      this.db.ticket.count({ where: { resolvedAt: null, status: { notIn: ['CLOSED'] as never[] } } }),
      this.db.ticket.count({
        where: {
          resolvedAt: null,
          status: { notIn: ['CLOSED'] as never[] },
          slaDueAt: { lt: now },
        },
      }),
      this.db.insight.findMany({
        where: { acknowledgedAt: null },
        orderBy: [{ severity: 'desc' }, { createdAt: 'desc' }],
        take: 10,
        select: {
          id: true,
          category: true,
          severity: true,
          title: true,
          explanation: true,
          recommendedAction: true,
          createdAt: true,
        },
      }),
    ]);

    void thirtyDaysAgo;
    const pipeline = pipelineByStage.map((g) => ({
      stage: g.stage,
      count: g._count._all,
      value: g._sum.amount ?? 0,
    }));

    return {
      generatedFor: ctx.organizationId,
      sales: {
        pipeline,
        wonThisMonth: {
          count: wonThisMonth._count._all,
          value: wonThisMonth._sum.amount ?? 0,
        },
        lostThisMonth: lostThisMonth._count._all,
      },
      finance: {
        revenueMonthToDate: revenueMtd._sum.amountPaid ?? 0,
        accountsReceivable: {
          billedOpen: outstandingAr.grossBilled,
          partiallyCollected: outstandingAr.collectedOnPartials,
        },
        expensesMonthToDate: expensesMtd._sum.amount ?? 0,
      },
      inventory: { lowStockProducts: lowStockCount },
      people: { activeEmployees: headcount, openPositions },
      support: { openTickets, slaBreached: slaBreachedTickets },
      insights,
    };
  }
}
