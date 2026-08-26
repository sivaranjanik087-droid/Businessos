/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from 'zod';

// ── Tool registry ────────────────────────────────────────────────────────────
// Each tool has:
//   name, description, schema (Zod), execute(ctx, input) → data
//   minRole — checked before execution (OWNER/ADMIN/FINANCE_MANAGER etc.)

export interface ToolContext {
  prisma: any;
  organizationId: string;
  userId: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  schema: z.ZodTypeAny;
  minRole?: string[];
  execute: (ctx: ToolContext, input: any) => Promise<unknown>;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const MONTH_START = () => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), 1);
};

// ── Tool definitions ─────────────────────────────────────────────────────────

export const getRevenueData: ToolDefinition = {
  name: 'getRevenueData',
  description:
    'Revenue data for a period: total revenue, invoice count, average invoice value. Defaults to current month.',
  schema: z.object({
    startDate: z.string().optional().describe('ISO date, defaults to month start'),
    endDate: z.string().optional().describe('ISO date, defaults to now'),
  }),
  execute: async (ctx, input) => {
    const start = input.startDate ? new Date(input.startDate) : MONTH_START();
    const end = input.endDate ? new Date(input.endDate) : new Date();
    const [agg, invoices] = await Promise.all([
      ctx.prisma.invoice.aggregate({
        where: {
          organizationId: ctx.organizationId,
          status: { in: ['PAID', 'PARTIALLY_PAID'] },
          issueDate: { gte: start, lte: end },
        },
        _sum: { total: true, amountPaid: true },
        _count: { _all: true },
      }),
      ctx.prisma.invoice.findMany({
        where: {
          organizationId: ctx.organizationId,
          status: { in: ['PAID', 'PARTIALLY_PAID'] },
          issueDate: { gte: start, lte: end },
        },
        select: { id: true, number: true, total: true, amountPaid: true, issueDate: true },
        orderBy: { issueDate: 'desc' },
        take: 20,
      }),
    ]);
    const total = Number(agg._sum.total ?? 0);
    const count = agg._count._all;
    return {
      period: { start: start.toISOString(), end: end.toISOString() },
      totalRevenue: total,
      invoiceCount: count,
      averageInvoice: count > 0 ? total / count : 0,
      recentInvoices: invoices,
    };
  },
};

export const getExpenseData: ToolDefinition = {
  name: 'getExpenseData',
  description:
    'Expense data for a period: total, category breakdown, recurring portion.',
  schema: z.object({
    startDate: z.string().optional(),
    endDate: z.string().optional(),
  }),
  execute: async (ctx, input) => {
    const start = input.startDate ? new Date(input.startDate) : MONTH_START();
    const end = input.endDate ? new Date(input.endDate) : new Date();
    const [agg, byCategory, recurring] = await Promise.all([
      ctx.prisma.expense.aggregate({
        where: { organizationId: ctx.organizationId, incurredAt: { gte: start, lte: end } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      ctx.prisma.expense.groupBy({
        by: ['categoryId'],
        where: { organizationId: ctx.organizationId, incurredAt: { gte: start, lte: end } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      ctx.prisma.expense.aggregate({
        where: { organizationId: ctx.organizationId, isRecurring: true, incurredAt: { gte: start, lte: end } },
        _sum: { amount: true },
      }),
    ]);
    return {
      period: { start: start.toISOString(), end: end.toISOString() },
      totalExpenses: Number(agg._sum.amount ?? 0),
      expenseCount: agg._count._all,
      recurringTotal: Number(recurring._sum.amount ?? 0),
      byCategory: byCategory.map((c: any) => ({
        categoryId: c.categoryId,
        total: Number(c._sum.amount ?? 0),
        count: c._count._all,
      })),
    };
  },
};

export const getProfitData: ToolDefinition = {
  name: 'getProfitData',
  description: 'Net profit for a period (revenue minus expenses).',
  schema: z.object({
    startDate: z.string().optional(),
    endDate: z.string().optional(),
  }),
  execute: async (ctx, input) => {
    const start = input.startDate ? new Date(input.startDate) : MONTH_START();
    const end = input.endDate ? new Date(input.endDate) : new Date();
    const [rev, exp] = await Promise.all([
      ctx.prisma.invoice.aggregate({
        where: {
          organizationId: ctx.organizationId,
          status: { in: ['PAID', 'PARTIALLY_PAID'] },
          issueDate: { gte: start, lte: end },
        },
        _sum: { amountPaid: true },
      }),
      ctx.prisma.expense.aggregate({
        where: { organizationId: ctx.organizationId, incurredAt: { gte: start, lte: end } },
        _sum: { amount: true },
      }),
    ]);
    const revenue = Number(rev._sum.amountPaid ?? 0);
    const expenses = Number(exp._sum.amount ?? 0);
    return {
      period: { start: start.toISOString(), end: end.toISOString() },
      revenue,
      expenses,
      netProfit: revenue - expenses,
      margin: revenue > 0 ? ((revenue - expenses) / revenue) * 100 : 0,
    };
  },
};

export const getCustomerData: ToolDefinition = {
  name: 'getCustomerData',
  description: 'Customer overview: count, top customers by deal value, at-risk customers.',
  schema: z.object({}),
  execute: async (ctx) => {
    const [total, topDeals, recentCustomers] = await Promise.all([
      ctx.prisma.customer.count({ where: { organizationId: ctx.organizationId } }),
      ctx.prisma.deal.groupBy({
        by: ['customerId'],
        where: { organizationId: ctx.organizationId, stage: { not: 'LOST' } },
        _sum: { amount: true },
        _count: { _all: true },
        orderBy: { _sum: { amount: 'desc' } },
        take: 5,
      }),
      ctx.prisma.customer.findMany({
        where: { organizationId: ctx.organizationId },
        select: { id: true, name: true, email: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ]);
    return {
      totalCustomers: total,
      topByDealValue: topDeals.map((d: any) => ({
        customerId: d.customerId,
        dealValue: Number(d._sum.amount ?? 0),
        dealCount: d._count._all,
      })),
      recentCustomers,
    };
  },
};

export const getCustomerRisk: ToolDefinition = {
  name: 'getCustomerRisk',
  description:
    'Identifies at-risk customers: overdue invoices, aging receivables, no recent activity.',
  schema: z.object({}),
  execute: async (ctx) => {
    const [overdue, aging] = await Promise.all([
      ctx.prisma.invoice.findMany({
        where: {
          organizationId: ctx.organizationId,
          status: { in: ['SENT', 'PARTIALLY_PAID'] },
          dueDate: { lt: new Date() },
        },
        select: { id: true, customerId: true, total: true, amountPaid: true, dueDate: true },
        orderBy: { dueDate: 'asc' },
        take: 10,
      }),
      ctx.prisma.invoice.groupBy({
        by: ['customerId'],
        where: {
          organizationId: ctx.organizationId,
          status: { in: ['SENT', 'PARTIALLY_PAID'] },
        },
        _sum: { total: true, amountPaid: true },
      }),
    ]);
    return {
      overdueInvoices: overdue.map((i: any) => ({
        customerId: i.customerId,
        invoiceId: i.id,
        outstanding: Number(i.total) - Number(i.amountPaid),
        dueDate: i.dueDate,
      })),
      totalExposure: aging.reduce(
        (sum: number, g: any) => sum + Number(g._sum.total ?? 0) - Number(g._sum.amountPaid ?? 0),
        0,
      ),
    };
  },
};

export const getSalesPipeline: ToolDefinition = {
  name: 'getSalesPipeline',
  description: 'Current sales pipeline: deals by stage, total value, average deal size.',
  schema: z.object({}),
  execute: async (ctx) => {
    const byStage = await ctx.prisma.deal.groupBy({
      by: ['stage'],
      where: { organizationId: ctx.organizationId, stage: { notIn: ['WON', 'LOST'] } },
      _sum: { amount: true },
      _count: { _all: true },
    });
    const totalOpen = byStage.reduce((s: number, g: any) => s + g._count._all, 0);
    const totalValue = byStage.reduce((s: number, g: any) => s + Number(g._sum.amount ?? 0), 0);
    return {
      stages: byStage.map((g: any) => ({
        stage: g.stage,
        count: g._count._all,
        value: Number(g._sum.amount ?? 0),
      })),
      totalOpenDeals: totalOpen,
      totalPipelineValue: totalValue,
      averageDealSize: totalOpen > 0 ? totalValue / totalOpen : 0,
    };
  },
};

export const getInventoryRisk: ToolDefinition = {
  name: 'getInventoryRisk',
  description: 'Low-stock products and recent stock movements.',
  schema: z.object({}),
  execute: async (ctx) => {
    const levels = await ctx.prisma.stockLevel.findMany({
      where: { organizationId: ctx.organizationId, quantity: { gt: 0 } },
      select: {
        quantity: true,
        reorderPoint: true,
        product: { select: { id: true, name: true, sku: true, reorderPoint: true } },
      },
    });
    const lowStock = levels
      .filter((l: any) => l.quantity <= (l.reorderPoint ?? l.product.reorderPoint))
      .map((l: any) => ({
        productId: l.product.id,
        name: l.product.name,
        sku: l.product.sku,
        quantity: l.quantity,
        reorderPoint: l.reorderPoint ?? l.product.reorderPoint,
      }));
    return {
      totalTrackedProducts: levels.length,
      lowStockCount: lowStock.length,
      lowStock,
    };
  },
};

export const getSupplierPerformance: ToolDefinition = {
  name: 'getSupplierPerformance',
  description: 'Supplier stats: order count, total spend, recent POs.',
  schema: z.object({}),
  execute: async (ctx) => {
    const suppliers = await ctx.prisma.supplier.findMany({
      where: { organizationId: ctx.organizationId },
      select: {
        id: true,
        name: true,
        _count: { select: { purchaseOrders: true } },
      },
    });
    return {
      totalSuppliers: suppliers.length,
      suppliers: suppliers.map((s: any) => ({
        id: s.id,
        name: s.name,
        orderCount: s._count.purchaseOrders,
      })),
    };
  },
};

export const getSupportMetrics: ToolDefinition = {
  name: 'getSupportMetrics',
  description: 'Support metrics: open tickets, SLA breaches, resolution rate, avg resolution time.',
  schema: z.object({}),
  execute: async (ctx) => {
    const [open, breached, resolvedThisWeek, recentlyResolved] = await Promise.all([
      ctx.prisma.ticket.count({
        where: { organizationId: ctx.organizationId, resolvedAt: null, status: { not: 'CLOSED' } },
      }),
      ctx.prisma.ticket.count({
        where: {
          organizationId: ctx.organizationId,
          resolvedAt: null,
          status: { not: 'CLOSED' },
          slaDueAt: { lt: new Date() },
        },
      }),
      ctx.prisma.ticket.count({
        where: {
          organizationId: ctx.organizationId,
          resolvedAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
        },
      }),
      ctx.prisma.ticket.findMany({
        where: {
          organizationId: ctx.organizationId,
          resolvedAt: { not: null },
          createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
        },
        select: { createdAt: true, resolvedAt: true },
        take: 50,
      }),
    ]);
    const avgResolutionHours =
      recentlyResolved.length > 0
        ? recentlyResolved.reduce((s: number, t: any) => {
            const diff = (t.resolvedAt.getTime() - t.createdAt.getTime()) / 3600_000;
            return s + diff;
          }, 0) / recentlyResolved.length
        : 0;
    return {
      openTickets: open,
      slaBreached: breached,
      resolvedLast7Days: resolvedThisWeek,
      avgResolutionHours: Math.round(avgResolutionHours * 10) / 10,
    };
  },
};

export const getEmployeeMetrics: ToolDefinition = {
  name: 'getEmployeeMetrics',
  description: 'HR metrics: headcount, open positions, department distribution.',
  schema: z.object({}),
  execute: async (ctx) => {
    const [headcount, openPositions, byDepartment] = await Promise.all([
      ctx.prisma.employee.count({
        where: { organizationId: ctx.organizationId, status: 'ACTIVE' },
      }),
      ctx.prisma.jobOpening.count({
        where: { organizationId: ctx.organizationId, status: 'OPEN' },
      }),
      ctx.prisma.employee.groupBy({
        by: ['departmentId'],
        where: { organizationId: ctx.organizationId, status: 'ACTIVE' },
        _count: { _all: true },
      }),
    ]);
    return {
      activeEmployees: headcount,
      openPositions,
      byDepartment: byDepartment.map((d: any) => ({
        departmentId: d.departmentId,
        count: d._count._all,
      })),
    };
  },
};

// ── Registry ─────────────────────────────────────────────────────────────────

export const AI_TOOLS: ToolDefinition[] = [
  getRevenueData,
  getExpenseData,
  getProfitData,
  getCustomerData,
  getCustomerRisk,
  getSalesPipeline,
  getInventoryRisk,
  getSupplierPerformance,
  getSupportMetrics,
  getEmployeeMetrics,
];

export const TOOL_MAP = Object.fromEntries(AI_TOOLS.map((t) => [t.name, t]));

/** Convert tool definitions to OpenAI function-calling format. */
export function toOpenAITools(): unknown[] {
  return AI_TOOLS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: zodToJsonSchema(t.schema),
    },
  }));
}

/** Minimal Zod→JSON Schema converter (avoids zod-to-json-schema dependency). */
function zodToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  if (schema instanceof z.ZodObject) {
    const shape = schema.shape;
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [key, val] of Object.entries(shape)) {
      properties[key] = zodFieldToJson(val as z.ZodTypeAny);
      if (!(val as any).isOptional()) required.push(key);
    }
    return { type: 'object', properties, required };
  }
  return { type: 'object', properties: {} };
}

function zodFieldToJson(schema: z.ZodTypeAny): Record<string, unknown> {
  if (schema instanceof z.ZodString) return { type: 'string', description: (schema as any)._def.description };
  if (schema instanceof z.ZodNumber) return { type: 'number' };
  if (schema instanceof z.ZodBoolean) return { type: 'boolean' };
  if (schema instanceof z.ZodOptional) return zodFieldToJson(schema.unwrap());
  if (schema instanceof z.ZodDefault) return zodFieldToJson((schema as any)._def.innerType);
  return { type: 'string' };
}
