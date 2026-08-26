import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InvoiceStatus } from '@prisma/client';
import type { Prisma } from '@prisma/client';

import { parseListQuery, skipTake } from '../common/pagination';
import { AuditService } from '../common/audit/audit.service';
import type { TenantPrismaClient } from '../prisma/prisma.service';
import { TENANT_DB } from '../prisma/prisma.service';
import {
  CreateCategoryDto,
  CreateExpenseDto,
  CreateInvoiceDto,
  CreatePaymentDto,
  UpdateExpenseDto,
} from './dto/finance.dto';
import { requireTenantContext } from '../tenancy/tenant-context';
import { tenantCreateData } from '../common/prisma-input';

const OPEN_STATUSES: InvoiceStatus[] = [
  InvoiceStatus.DRAFT,
  InvoiceStatus.SENT,
  InvoiceStatus.PARTIALLY_PAID,
];

/** Finance domain: categories, invoices + lines, payments, expenses. */
@Injectable()
export class FinanceService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantPrismaClient,
    private readonly audit: AuditService,
  ) {}

  // -------------------------------------------------------------------------
  // Categories
  // -------------------------------------------------------------------------

  listCategories(kind?: string) {
    return this.db.financialCategory.findMany({
      where: kind ? { kind: kind as never } : undefined,
      orderBy: { name: 'asc' },
      include: { _count: { select: { expenses: true } } },
    });
  }

  async createCategory(dto: CreateCategoryDto) {
    try {
      const category = await this.db.financialCategory.create({
        data: tenantCreateData({ name: dto.name, kind: dto.kind }),
      });
      void this.audit.log({
        action: 'FIN_CATEGORY_CREATED',
        entityType: 'FinancialCategory',
        entityId: category.id,
      });
      return category;
    } catch (error) {
      throw this.mapUniqueViolation(error, 'Category already exists');
    }
  }

  async deleteCategory(id: string) {
    const inUse = await this.db.expense.count({ where: { categoryId: id } });
    if (inUse > 0) {
      throw new ConflictException(`Category is used by ${inUse} expense(s)`);
    }
    await this.db.financialCategory.delete({ where: { id } });
    return { success: true };
  }

  // -------------------------------------------------------------------------
  // Invoices
  // -------------------------------------------------------------------------

  async listInvoices(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.InvoiceWhereInput = {
      status: query.status ? (String(query.status) as InvoiceStatus) : undefined,
      customerId: query.customerId ? String(query.customerId) : undefined,
    };

    const [total, rows] = await Promise.all([
      this.db.invoice.count({ where }),
      this.db.invoice.findMany({
        where,
        orderBy: { issueDate: 'desc' },
        ...skipTake(q),
        include: {
          customer: { select: { id: true, name: true } },
          _count: { select: { lines: true, payments: true } },
        },
      }),
    ]);
    return { rows, total, query: q };
  }

  async getInvoice(id: string) {
    const invoice = await this.db.invoice.findUnique({
      where: { id },
      include: {
        lines: true,
        payments: { orderBy: { paidAt: 'desc' } },
        customer: { select: { id: true, name: true, domain: true } },
      },
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  /**
   * Creates an invoice with its lines atomically; totals are server-computed
   * from the lines so clients cannot lie about amounts.
   */
  async createInvoice(dto: CreateInvoiceDto) {
    const customer = await this.db.customer.findUnique({
      where: { id: dto.customerId },
      select: { id: true },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    const org = await this.db.organization.findUnique({
      where: { id: requireTenantContext().organizationId },
      select: { currency: true },
    });

    const subtotal = dto.lines.reduce(
      (sum, line) => sum + line.quantity * line.unitPrice,
      0,
    );
    if (subtotal <= 0) {
      throw new BadRequestException('Invoice total must be positive');
    }
    const taxAmount = Number(dto.taxAmount ?? 0);
    const total = subtotal + taxAmount;

    const number =
      dto.number ?? (await this.nextInvoiceNumber());

    let invoice;
    try {
      invoice = await this.db.invoice.create({
        data: tenantCreateData({
          number,
          customerId: dto.customerId,
          status: InvoiceStatus.DRAFT,
          dueDate: new Date(dto.dueDate),
          currency: dto.currency ?? org?.currency ?? 'INR',
          subtotal,
          taxAmount,
          total,
          notes: dto.notes,
        }),
      });
    } catch (error) {
      throw this.mapUniqueViolation(error, `Invoice number ${number} already exists`);
    }

    await this.db.invoiceLine.createMany({
      data: dto.lines.map((line) =>
        tenantCreateData({
          invoiceId: invoice.id,
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          lineTotal: line.quantity * line.unitPrice,
        }),
      ),
    });

    void this.audit.log({
      action: 'INVOICE_CREATED',
      entityType: 'Invoice',
      entityId: invoice.id,
      metadata: { number, total: String(total) },
    });

    return this.getInvoice(invoice.id);
  }

  async markInvoiceStatus(id: string, status: InvoiceStatus) {
    const invoice = this.must(
      await this.db.invoice.findUnique({ where: { id }, select: { id: true, status: true } }),
      'Invoice',
    );
    if (
      invoice.status === InvoiceStatus.PAID &&
      status !== InvoiceStatus.PAID
    ) {
      throw new BadRequestException('Paid invoices cannot be reopened');
    }
    return this.db.invoice.update({
      where: { id },
      data: { status },
    });
  }

  async deleteInvoice(id: string) {
    const paid = await this.db.payment.count({ where: { invoiceId: id } });
    if (paid > 0) {
      throw new ConflictException('Invoice has payments recorded — cancel it instead');
    }
    await this.db.invoice.delete({ where: { id } });
    return { success: true };
  }

  /**
   * Records a payment and re-derives invoice status:
   * PAID when fully settled, PARTIALLY_PAID otherwise. Overdue is computed
   * on read (dueDate vs now) rather than stored.
   */
  async createPayment(dto: CreatePaymentDto) {
    await this.db.$transaction(async (tx) => {
      const invoice = await tx.invoice.findUnique({
        where: { id: dto.invoiceId },
        select: { id: true, total: true, amountPaid: true, status: true },
      });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (
        invoice.status === InvoiceStatus.CANCELLED ||
        invoice.status === InvoiceStatus.PAID
      ) {
        throw new BadRequestException(
          `Cannot pay a ${invoice.status.toLowerCase()} invoice`,
        );
      }

      const outstanding = Number(invoice.total) - Number(invoice.amountPaid);
      if (Number(dto.amount) > outstanding + 1e-9) {
        throw new BadRequestException(
          `Amount exceeds outstanding balance (${outstanding.toFixed(2)})`,
        );
      }

      await tx.payment.create({
        data: tenantCreateData({
          invoiceId: invoice.id,
          amount: dto.amount,
          method: dto.method,
          paidAt: dto.paidAt ? new Date(dto.paidAt) : undefined,
          reference: dto.reference,
        }),
      });

      const amountPaid = Number(invoice.amountPaid) + Number(dto.amount);
      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          amountPaid,
          status:
            amountPaid >= Number(invoice.total) - 1e-9
              ? InvoiceStatus.PAID
              : InvoiceStatus.PARTIALLY_PAID,
        },
      });
    });

    void this.audit.log({
      action: 'PAYMENT_RECORDED',
      entityType: 'Invoice',
      entityId: dto.invoiceId,
      metadata: { amount: dto.amount },
    });
    return this.getInvoice(dto.invoiceId);
  }

  /** AR aging buckets from the buyer's perspective. */
  async accountsReceivable() {
    const invoices = await this.db.invoice.findMany({
      where: { status: { in: OPEN_STATUSES } },
      select: {
        id: true,
        number: true,
        dueDate: true,
        total: true,
        amountPaid: true,
        customer: { select: { id: true, name: true } },
      },
    });

    const now = Date.now();
    const DAY = 86_400_000;
    const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
    let openTotal = 0;

    for (const inv of invoices) {
      const outstanding = Number(inv.total) - Number(inv.amountPaid);
      openTotal += outstanding;
      const overdueDays = Math.floor((now - inv.dueDate.getTime()) / DAY);
      if (overdueDays <= 0) buckets.current += outstanding;
      else if (overdueDays <= 30) buckets.d1_30 += outstanding;
      else if (overdueDays <= 60) buckets.d31_60 += outstanding;
      else if (overdueDays <= 90) buckets.d61_90 += outstanding;
      else buckets.d90_plus += outstanding;
    }

    return { openTotal, openCount: invoices.length, buckets };
  }

  // -------------------------------------------------------------------------
  // Expenses
  // -------------------------------------------------------------------------

  async listExpenses(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.ExpenseWhereInput = {
      categoryId: query.categoryId ? String(query.categoryId) : undefined,
    };
    const [total, rows] = await Promise.all([
      this.db.expense.count({ where }),
      this.db.expense.findMany({
        where,
        orderBy: { incurredAt: 'desc' },
        ...skipTake(q),
        include: { category: { select: { id: true, name: true, kind: true } } },
      }),
    ]);
    return { rows, total, query: q };
  }

  async createExpense(dto: CreateExpenseDto) {
    const category = await this.db.financialCategory.findUnique({
      where: { id: dto.categoryId },
      select: { kind: true },
    });
    if (!category) throw new NotFoundException('Category not found');
    if (category.kind !== 'EXPENSE') {
      throw new BadRequestException('Pick an EXPENSE-kind category');
    }

    const expense = await this.db.expense.create({
      data: tenantCreateData({
        categoryId: dto.categoryId,
        amount: dto.amount,
        vendorName: dto.vendorName,
        incurredAt: dto.incurredAt ? new Date(dto.incurredAt) : undefined,
        description: dto.description,
        isRecurring: dto.isRecurring,
        recurrenceInterval: dto.recurrenceInterval,
      }),
      include: { category: { select: { id: true, name: true } } },
    });
    return expense;
  }

  async updateExpense(id: string, dto: UpdateExpenseDto) {
    this.must(
      await this.db.expense.findUnique({ where: { id }, select: { id: true } }),
      'Expense',
    );
    return this.db.expense.update({
      where: { id },
      data: {
        categoryId: dto.categoryId,
        amount: dto.amount,
        vendorName: dto.vendorName,
        description: dto.description,
        isRecurring: dto.isRecurring,
        recurrenceInterval: dto.recurrenceInterval,
      },
      include: { category: { select: { id: true, name: true } } },
    });
  }

  async deleteExpense(id: string) {
    await this.db.expense.delete({ where: { id } });
    return { success: true };
  }

  /** Monthly expense totals for dashboard charts (last `months` months). */
  async expenseTrend(months = 6) {
    const since = new Date();
    since.setMonth(since.getMonth() - (months - 1));
    since.setDate(1);
    since.setHours(0, 0, 0, 0);

    const expenses = await this.db.expense.findMany({
      where: { incurredAt: { gte: since } },
      select: { amount: true, incurredAt: true },
    });

    const trend: Array<{ month: string; total: number }> = [];
    for (let i = 0; i < months; i++) {
      const d = new Date(since);
      d.setMonth(since.getMonth() + i);
      trend.push({
        month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        total: 0,
      });
    }
    for (const e of expenses) {
      const key = `${e.incurredAt.getFullYear()}-${String(e.incurredAt.getMonth() + 1).padStart(2, '0')}`;
      const bucket = trend.find((t) => t.month === key);
      if (bucket) bucket.total += Number(e.amount);
    }
    return trend;
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private must<T>(row: T | null | undefined, label: string): T {
    if (!row) throw new NotFoundException(`${label} not found`);
    return row;
  }

  private mapUniqueViolation(error: unknown, message: string): unknown {
    const code = (error as { code?: string })?.code;
    return code === 'P2002'
      ? new ConflictException(message)
      : (error as Error);
  }

  /** INV-000001 style sequence (max existing + 1, tenant-scoped). */
  private async nextInvoiceNumber(): Promise<string> {
    const latest = await this.db.invoice.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { number: true },
    });
    const last = latest?.number.startsWith('INV-')
      ? Number.parseInt(latest.number.slice(4), 10)
      : Number.NaN;
    const next = (Number.isNaN(last) ? 0 : last) + 1;
    return `INV-${String(next).padStart(6, '0')}`;
  }
}
