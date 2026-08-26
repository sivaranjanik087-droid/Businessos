import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TicketPriority, TicketStatus } from '@prisma/client';
import type { Prisma } from '@prisma/client';

import { contains, parseListQuery, skipTake } from '../common/pagination';
import { AuditService } from '../common/audit/audit.service';
import type { TenantPrismaClient } from '../prisma/prisma.service';
import { TENANT_DB } from '../prisma/prisma.service';
import { requireTenantContext } from '../tenancy/tenant-context';
import { tenantCreateData } from '../common/prisma-input';
import {
  CreateTicketCommentDto,
  CreateTicketDto,
  UpdateTicketDto,
} from './dto/support.dto';

const SLA_HOURS_BY_PRIORITY: Record<TicketPriority, number> = {
  URGENT: 4,
  HIGH: 8,
  MEDIUM: 24,
  LOW: 72,
};

const OPEN_STATUSES: TicketStatus[] = [
  TicketStatus.OPEN,
  TicketStatus.ASSIGNED,
  TicketStatus.IN_PROGRESS,
  TicketStatus.WAITING,
];

/** Support desk: tickets with SLA clocks and threaded comments. */
@Injectable()
export class SupportService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantPrismaClient,
    private readonly audit: AuditService,
  ) {}

  async listTickets(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const ctx = requireTenantContext();
    const where: Prisma.TicketWhereInput = {
      OR: q.search
        ? [{ subject: contains(q.search) }, { number: contains(q.search) }]
        : undefined,
      status: query.status ? (String(query.status) as TicketStatus) : undefined,
      priority: query.priority
        ? (String(query.priority) as TicketPriority)
        : undefined,
      customerId: query.customerId ? String(query.customerId) : undefined,
      assigneeUserId:
        query.mine === 'true'
          ? ctx.userId
          : query.assigneeUserId !== undefined
            ? String(query.assigneeUserId)
            : undefined,
    };
    if (query.overdue === 'true') {
      where.slaDueAt = { lt: new Date() };
      where.status = { in: OPEN_STATUSES as never[] };
    }

    const [total, rows] = await Promise.all([
      this.db.ticket.count({ where }),
      this.db.ticket.findMany({
        where,
        orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
        ...skipTake(q),
        include: {
          customer: { select: { id: true, name: true } },
          assignee: { select: { id: true, name: true } },
          _count: { select: { comments: true } },
        },
      }),
    ]);
    return { rows, total, query: q };
  }

  /** TK-00001 sequence per organization. */
  async createTicket(dto: CreateTicketDto) {
    const ctx = requireTenantContext();
    const customer = await this.db.customer.findUnique({
      where: { id: dto.customerId },
      select: { id: true },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    const latest = await this.db.ticket.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { number: true },
    });
    const lastNum = latest?.number.startsWith('TK-')
      ? Number.parseInt(latest.number.slice(3), 10)
      : Number.NaN;
    const number = `TK-${String((Number.isNaN(lastNum) ? 0 : lastNum) + 1).padStart(5, '0')}`;

    const slaDueAt = new Date(
      Date.now() + SLA_HOURS_BY_PRIORITY[dto.priority ?? 'MEDIUM'] * 3600_000,
    );

    const ticket = await this.db.ticket.create({
      data: tenantCreateData({
        number,
        customerId: dto.customerId,
        subject: dto.subject,
        description: dto.description,
        category: dto.category,
        priority: dto.priority,
        status: dto.assigneeUserId ? TicketStatus.ASSIGNED : TicketStatus.OPEN,
        assigneeUserId: dto.assigneeUserId ?? undefined,
        createdById: ctx.userId,
        slaDueAt,
      }),
      include: {
        customer: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true } },
      },
    });

    void this.audit.log({
      action: 'TICKET_CREATED',
      entityType: 'Ticket',
      entityId: ticket.id,
      metadata: { number, priority: ticket.priority },
    });
    return ticket;
  }

  async getTicket(id: string) {
    const ticket = await this.db.ticket.findUnique({
      where: { id },
      include: {
        customer: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true } },
        comments: {
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { id: true, name: true } } },
        },
      },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
    return ticket;
  }

  /** Status transitions enforce the happy-path rules; resolve stamps resolvedAt. */
  async updateTicket(id: string, dto: UpdateTicketDto) {
    const existing = this.must(
      await this.db.ticket.findUnique({ where: { id } }),
      'Ticket',
    );

    // "me" resolves to the caller; null clears the assignment.
    const resolvedAssignee =
      dto.assigneeUserId === 'me'
        ? requireTenantContext().userId
        : dto.assigneeUserId;

    if (
      dto.status === TicketStatus.RESOLVED &&
      existing!.status === TicketStatus.CLOSED
    ) {
      throw new BadRequestException('Closed tickets cannot be reopened');
    }

    const nextAssignee =
      resolvedAssignee === null
        ? null
        : resolvedAssignee !== undefined
          ? resolvedAssignee
          : existing!.assigneeUserId;

    let nextStatus = dto.status;
    if (
      nextAssignee &&
      !nextStatus &&
      (existing!.status === TicketStatus.OPEN ||
        existing!.status === TicketStatus.ASSIGNED)
    ) {
      nextStatus = TicketStatus.ASSIGNED;
    }

    const updated = await this.db.ticket.update({
      where: { id },
      data: {
        status: nextStatus,
        priority: dto.priority,
        assigneeUserId: nextAssignee ?? null,
        resolvedAt:
          nextStatus === TicketStatus.RESOLVED && !existing!.resolvedAt
            ? new Date()
            : undefined,
      },
      include: {
        customer: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true } },
      },
    });
    return updated;
  }

  async addComment(id: string, dto: CreateTicketCommentDto) {
    this.must(
      await this.db.ticket.findUnique({ where: { id }, select: { id: true } }),
      'Ticket',
    );
    const ctx = requireTenantContext();
    return this.db.ticketComment.create({
      data: tenantCreateData({
        ticketId: id,
        authorUserId: ctx.userId,
        body: dto.body,
        isInternal: dto.isInternal ?? false,
      }),
      include: { author: { select: { id: true, name: true } } },
    });
  }

  /** Queue health: open by priority + SLA-breach count. */
  async queueStats() {
    const grouped = await this.db.ticket.groupBy({
      by: ['priority'],
      where: { status: { in: OPEN_STATUSES as never[] } },
      _count: { _all: true },
    });
    const breached = await this.db.ticket.count({
      where: { status: { in: OPEN_STATUSES as never[] }, slaDueAt: { lt: new Date() } },
    });
    const resolvedThisWeek = await this.db.ticket.count({
      where: {
        resolvedAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
      },
    });
    return {
      openByPriority: grouped.map((g) => ({
        priority: g.priority,
        count: g._count._all,
      })),
      slaBreached: breached,
      resolvedLast7Days: resolvedThisWeek,
    };
  }

  private must<T>(row: T | null | undefined, label: string): T {
    if (!row) throw new NotFoundException(`${label} not found`);
    return row;
  }
}
