import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CustomerStatus, DealStage, LeadStatus, TaskStatus } from '@prisma/client';
import type { Prisma } from '@prisma/client';

import { contains, parseListQuery, skipTake } from '../common/pagination';
import { tenantCreateData } from '../common/prisma-input';
import { AuditService } from '../common/audit/audit.service';
import type { TenantPrismaClient } from '../prisma/prisma.service';
import { TENANT_DB } from '../prisma/prisma.service';
import { requireTenantContext } from '../tenancy/tenant-context';
import {
  CreateActivityDto,
  CreateContactDto,
  CreateCustomerDto,
  CreateDealDto,
  CreateLeadDto,
  CreateNoteDto,
  CreateTaskDto,
  ConvertLeadDto,
  UpdateContactDto,
  UpdateCustomerDto,
  UpdateDealDto,
  UpdateLeadDto,
  UpdateTaskDto,
} from './dto/crm.dto';

/**
 * CRM domain: customers → contacts → leads → deals, plus the activity trail,
 * tasks and free-form notes that hang off them.
 *
 * Every query runs on the tenant client; organizationId is enforced by the
 * Prisma extension, so cross-org ids simply resolve to "not found".
 */
@Injectable()
export class CrmService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantPrismaClient,
    private readonly audit: AuditService,
  ) {}

  // -------------------------------------------------------------------------
  // Customers
  // -------------------------------------------------------------------------

  async listCustomers(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.CustomerWhereInput = {
      OR: q.search
        ? [{ name: contains(q.search) }, { domain: contains(q.search) }]
        : undefined,
      status: query.status ? (String(query.status) as CustomerStatus) : undefined,
    };

    const [total, rows] = await Promise.all([
      this.db.customer.count({ where }),
      this.db.customer.findMany({
        where,
        orderBy: [{ name: 'asc' }],
        ...skipTake(q),
        select: {
          id: true,
          name: true,
          domain: true,
          industry: true,
          status: true,
          createdAt: true,
          _count: { select: { contacts: true, deals: true } },
        },
      }),
    ]);
    return { rows, total, query: q };
  }

  async getCustomer(id: string) {
    const customer = await this.db.customer.findUnique({
      where: { id },
      include: {
        _count: { select: { deals: true, activities: true } },
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  async createCustomer(dto: CreateCustomerDto) {
    const customer = await this.db.customer.create({
      data: tenantCreateData(
        {
          name: dto.name,
          domain: dto.domain,
          industry: dto.industry,
          website: dto.website,
          status: dto.status,
          acquiredAt: dto.acquiredAt ? new Date(dto.acquiredAt) : undefined,
          notes: dto.notes,
        },
      ),
    });
    void this.audit.log({
      action: 'CUSTOMER_CREATED',
      entityType: 'Customer',
      entityId: customer.id,
      metadata: { name: customer.name },
    });
    return customer;
  }

  async updateCustomer(id: string, dto: UpdateCustomerDto) {
    this.must(await this.db.customer.findUnique({ where: { id }, select: { id: true } }), 'Customer');
    const updated = await this.db.customer.update({
      where: { id },
      data: tenantCreateData(
        {
          name: dto.name,
        domain: dto.domain,
        industry: dto.industry,
        website: dto.website,
        status: dto.status,
        acquiredAt: dto.acquiredAt ? new Date(dto.acquiredAt) : undefined,
        notes: dto.notes,
        },
      ),
    });
    void this.audit.log({
      action: 'CUSTOMER_UPDATED',
      entityType: 'Customer',
      entityId: id,
    });
    return updated;
  }

  async deleteCustomer(id: string) {
    // Restrict-relation guard: refuse when deals exist instead of exploding.
    const dealCount = await this.db.deal.count({ where: { customerId: id } });
    if (dealCount > 0) {
      throw new BadRequestException(
        `Customer has ${dealCount} deal(s) — reassign or delete them first`,
      );
    }
    await this.db.customer.delete({ where: { id } });
    void this.audit.log({
      action: 'CUSTOMER_DELETED',
      entityType: 'Customer',
      entityId: id,
    });
    return { success: true };
  }

  // -------------------------------------------------------------------------
  // Contacts
  // -------------------------------------------------------------------------

  async listContacts(customerId?: string) {
    return this.db.contact.findMany({
      where: customerId ? { customerId } : undefined,
      include: { customer: { select: { id: true, name: true } } },
      orderBy: [{ isPrimary: 'desc' }, { firstName: 'asc' }],
    });
  }

  async createContact(customerId: string, dto: CreateContactDto) {
    this.must(
      await this.db.customer.findUnique({ where: { id: customerId }, select: { id: true } }),
      'Customer',
    );
    const contact = await this.db.contact.create({
      data: tenantCreateData({
        customerId,
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email?.toLowerCase(),
        phone: dto.phone,
        title: dto.title,
        isPrimary: dto.isPrimary ?? false,
      }),
    });
    if (contact.isPrimary) {
      await this.demoteOtherPrimaries(contact.id, customerId);
    }
    return contact;
  }

  async updateContact(id: string, dto: UpdateContactDto) {
    const existing = await this.db.contact.findUnique({ where: { id } });
    this.must(existing, 'Contact');
    const updated = await this.db.contact.update({
      where: { id },
      data: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email === undefined ? undefined : dto.email.toLowerCase(),
        phone: dto.phone,
        title: dto.title,
        isPrimary: dto.isPrimary,
      },
    });
    if (updated.isPrimary && existing && !existing.isPrimary) {
      await this.demoteOtherPrimaries(id, existing.customerId);
    }
    return updated;
  }

  async deleteContact(id: string) {
    await this.db.contact.delete({ where: { id } });
    return { success: true };
  }

  private async demoteOtherPrimaries(keepId: string, customerId: string) {
    await this.db.contact.updateMany({
      where: { customerId, isPrimary: true, id: { not: keepId } },
      data: { isPrimary: false },
    });
  }

  // -------------------------------------------------------------------------
  // Leads
  // -------------------------------------------------------------------------

  async listLeads(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.LeadWhereInput = {
      OR: q.search
        ? [
            { companyName: contains(q.search) },
            { contactName: contains(q.search) },
            { email: contains(q.search) },
          ]
        : undefined,
      status: query.status ? (String(query.status) as LeadStatus) : undefined,
    };
    const [total, rows] = await Promise.all([
      this.db.lead.count({ where }),
      this.db.lead.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
        include: {
          owner: { select: { id: true, name: true } },
          convertedCustomer: { select: { id: true, name: true } },
        },
      }),
    ]);
    return { rows, total, query: q };
  }

  async createLead(dto: CreateLeadDto) {
    const ctx = requireTenantContext();
    const lead = await this.db.lead.create({
      data: tenantCreateData({
        companyName: dto.companyName,
        contactName: dto.contactName,
        email: dto.email?.toLowerCase(),
        phone: dto.phone,
        source: dto.source,
        status: dto.status,
        estimatedValue: dto.estimatedValue,
        ownerUserId: ctx.userId,
      }),
      include: { owner: { select: { id: true, name: true } } },
    });
    void this.audit.log({
      action: 'LEAD_CREATED',
      entityType: 'Lead',
      entityId: lead.id,
    });
    return lead;
  }

  async updateLead(id: string, dto: UpdateLeadDto) {
    this.must(
      await this.db.lead.findUnique({ where: { id }, select: { id: true } }),
      'Lead',
    );
    return this.db.lead.update({
      where: { id },
      data: {
        companyName: dto.companyName,
        contactName: dto.contactName,
        email: dto.email === undefined ? undefined : dto.email.toLowerCase(),
        phone: dto.phone,
        source: dto.source,
        status: dto.status,
        estimatedValue: dto.estimatedValue,
        lostReason: dto.lostReason,
      },
      include: { owner: { select: { id: true, name: true } } },
    });
  }

  /** Marks the lead CONVERTED and links it to an existing customer row. */
  async convertLead(id: string, dto: ConvertLeadDto) {
    const customer = await this.db.customer.findUnique({
      where: { id: dto.customerId },
      select: { id: true },
    });
    this.must(customer, 'Customer');

    const lead = await this.db.lead.findUnique({ where: { id } });
    this.must(lead, 'Lead');
    if (lead!.status === LeadStatus.CONVERTED) {
      throw new BadRequestException('Lead already converted');
    }

    const [updated] = await this.db.$transaction([
      this.db.lead.update({
        where: { id },
        data: {
          status: LeadStatus.CONVERTED,
          convertedCustomerId: dto.customerId,
        },
        include: {
          convertedCustomer: { select: { id: true, name: true } },
          owner: { select: { id: true, name: true } },
        },
      }),
    ]);

    void this.audit.log({
      action: 'LEAD_CONVERTED',
      entityType: 'Lead',
      entityId: id,
      metadata: { customerId: dto.customerId },
    });
    return updated;
  }

  async deleteLead(id: string) {
    await this.db.lead.delete({ where: { id } });
    return { success: true };
  }

  // -------------------------------------------------------------------------
  // Deals
  // -------------------------------------------------------------------------

  async listDeals(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.DealWhereInput = {
      OR: q.search ? [{ title: contains(q.search) }] : undefined,
      stage: query.stage ? (String(query.stage) as DealStage) : undefined,
      customerId: query.customerId ? String(query.customerId) : undefined,
    };
    const [total, rows] = await Promise.all([
      this.db.deal.count({ where }),
      this.db.deal.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        ...skipTake(q),
        include: {
          customer: { select: { id: true, name: true } },
          owner: { select: { id: true, name: true } },
        },
      }),
    ]);
    return { rows, total, query: q };
  }

  /** Kanban-friendly aggregation: value + count per stage. */
  async pipeline() {
    const grouped = await this.db.deal.groupBy({
      by: ['stage'],
      _count: { _all: true },
      _sum: { amount: true },
    });
    return grouped.map((g) => ({
      stage: g.stage,
      count: g._count._all,
      totalAmount: g._sum.amount ?? 0,
    }));
  }

  async createDeal(dto: CreateDealDto) {
    const ctx = requireTenantContext();
    const customer = await this.db.customer.findUnique({
      where: { id: dto.customerId },
      select: { id: true },
    });
    this.must(customer, 'Customer');

    const stageIsClosed = dto.stage !== undefined && this.isClosedStage(dto.stage);
    const deal = await this.db.deal.create({
      data: tenantCreateData({
        title: dto.title,
        customerId: dto.customerId,
        amount: dto.amount,
        probability: dto.probability,
        stage: dto.stage,
        expectedCloseDate: dto.expectedCloseDate
          ? new Date(dto.expectedCloseDate)
          : undefined,
        closedAt: stageIsClosed ? new Date() : undefined,
        ownerUserId: ctx.userId,
      }),
      include: {
        customer: { select: { id: true, name: true } },
        owner: { select: { id: true, name: true } },
      },
    });
    void this.audit.log({
      action: 'DEAL_CREATED',
      entityType: 'Deal',
      entityId: deal.id,
      metadata: { amount: String(deal.amount), stage: deal.stage },
    });
    return deal;
  }

  async updateDeal(id: string, dto: UpdateDealDto) {
    const existing = await this.db.deal.findUnique({ where: { id } });
    this.must(existing, 'Deal');

    const closing =
      dto.stage !== undefined &&
      this.isClosedStage(dto.stage) &&
      existing!.closedAt === null;

    const deal = await this.db.deal.update({
      where: { id },
      data: {
        title: dto.title,
        customerId: dto.customerId,
        amount: dto.amount,
        probability: dto.probability,
        stage: dto.stage,
        expectedCloseDate:
          dto.expectedCloseDate === undefined
            ? undefined
            : new Date(dto.expectedCloseDate),
        closedAt: closing ? new Date() : undefined,
        lostReason: dto.lostReason,
      },
      include: {
        customer: { select: { id: true, name: true } },
        owner: { select: { id: true, name: true } },
      },
    });

    void this.audit.log({
      action: 'DEAL_STAGE_CHANGED',
      entityType: 'Deal',
      entityId: id,
      metadata: { from: existing!.stage, to: deal.stage },
    });
    return deal;
  }

  async deleteDeal(id: string) {
    await this.db.deal.delete({ where: { id } });
    return { success: true };
  }

  private isClosedStage(stage: DealStage): boolean {
    return stage === DealStage.WON || stage === DealStage.LOST;
  }

  // -------------------------------------------------------------------------
  // Activities
  // -------------------------------------------------------------------------

  async listActivities(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.ActivityWhereInput = {
      type: query.type ? (String(query.type) as never) : undefined,
      customerId: query.customerId ? String(query.customerId) : undefined,
      dealId: query.dealId ? String(query.dealId) : undefined,
    };
    const [total, rows] = await Promise.all([
      this.db.activity.count({ where }),
      this.db.activity.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        ...skipTake(q),
        include: {
          user: { select: { id: true, name: true } },
          customer: { select: { id: true, name: true } },
          deal: { select: { id: true, title: true } },
        },
      }),
    ]);
    return { rows, total, query: q };
  }

  async createActivity(dto: CreateActivityDto) {
    const ctx = requireTenantContext();
    const activity = await this.db.activity.create({
      data: tenantCreateData({
        type: dto.type,
        subject: dto.subject,
        body: dto.body,
        occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : undefined,
        userId: ctx.userId,
        customerId: dto.customerId,
        contactId: dto.contactId,
        dealId: dto.dealId,
      }),
      include: {
        user: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true } },
        deal: { select: { id: true, title: true } },
      },
    });
    return activity;
  }

  // -------------------------------------------------------------------------
  // Tasks
  // -------------------------------------------------------------------------

  async listTasks(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const ctx = requireTenantContext();
    const mineOnly = query.mine === 'true' || query.mine === '1';
    const where: Prisma.TaskWhereInput = {
      status: query.status ? (String(query.status) as TaskStatus) : undefined,
      assigneeUserId:
        query.assigneeUserId !== undefined
          ? String(query.assigneeUserId)
          : mineOnly
            ? ctx.userId
            : undefined,
      customerId: query.customerId ? String(query.customerId) : undefined,
      dealId: query.dealId ? String(query.dealId) : undefined,
    };
    const [total, rows] = await Promise.all([
      this.db.task.count({ where }),
      this.db.task.findMany({
        where,
        orderBy: [{ dueDate: 'asc' }],
        ...skipTake(q),
        include: {
          assignee: { select: { id: true, name: true } },
          customer: { select: { id: true, name: true } },
          deal: { select: { id: true, title: true } },
        },
      }),
    ]);
    return { rows, total, query: q };
  }

  async createTask(dto: CreateTaskDto) {
    const ctx = requireTenantContext();
    const task = await this.db.task.create({
      data: tenantCreateData({
        title: dto.title,
        description: dto.description,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        priority: dto.priority,
        assigneeUserId: dto.assigneeUserId ?? ctx.userId,
        createdById: ctx.userId,
        customerId: dto.customerId,
        dealId: dto.dealId,
      }),
      include: {
        assignee: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true } },
        deal: { select: { id: true, title: true } },
      },
    });
    return task;
  }

  async updateTask(id: string, dto: UpdateTaskDto) {
    const existing = await this.db.task.findUnique({ where: { id } });
    this.must(existing, 'Task');

    const task = await this.db.task.update({
      where: { id },
      data: {
        title: dto.title,
        description: dto.description,
        dueDate: dto.dueDate === undefined ? undefined : new Date(dto.dueDate),
        status: dto.status,
        priority: dto.priority,
        assigneeUserId: dto.assigneeUserId,
      },
      include: {
        assignee: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true } },
        deal: { select: { id: true, title: true } },
      },
    });
    return task;
  }

  async deleteTask(id: string) {
    await this.db.task.delete({ where: { id } });
    return { success: true };
  }

  // -------------------------------------------------------------------------
  // Notes
  // -------------------------------------------------------------------------

  async listNotes(query: Record<string, unknown>) {
    const where: Prisma.NoteWhereInput = {
      customerId: query.customerId ? String(query.customerId) : undefined,
      dealId: query.dealId ? String(query.dealId) : undefined,
    };
    return this.db.note.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        author: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true } },
        deal: { select: { id: true, title: true } },
      },
    });
  }

  async createNote(dto: CreateNoteDto) {
    const ctx = requireTenantContext();
    return this.db.note.create({
      data: tenantCreateData({
        body: dto.body,
        authorUserId: ctx.userId,
        customerId: dto.customerId,
        dealId: dto.dealId,
      }),
      include: {
        author: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true } },
        deal: { select: { id: true, title: true } },
      },
    });
  }

  // -------------------------------------------------------------------------
  // Shared helpers
  // -------------------------------------------------------------------------

  private must<T>(row: T | null | undefined, label: string): T {
    if (!row) throw new NotFoundException(`${label} not found`);
    return row;
  }
}
