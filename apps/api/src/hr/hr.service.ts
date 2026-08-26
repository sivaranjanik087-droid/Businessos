import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ApplicationStage,
  EmployeeStatus,
  JobOpeningStatus,
} from '@prisma/client';
import type { Prisma } from '@prisma/client';

import { contains, parseListQuery, skipTake } from '../common/pagination';
import { AuditService } from '../common/audit/audit.service';
import type { TenantPrismaClient } from '../prisma/prisma.service';
import { TENANT_DB } from '../prisma/prisma.service';
import { tenantCreateData } from '../common/prisma-input';
import {
  CreateCandidateDto,
  CreateDepartmentDto,
  CreateEmployeeDto,
  CreateJobOpeningDto,
} from './dto/hr.dto';

/** HR & Workforce: departments, employees, hiring pipeline. */
@Injectable()
export class HrService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantPrismaClient,
    private readonly audit: AuditService,
  ) {}

  // -------------------------------------------------------------------------
  // Departments
  // -------------------------------------------------------------------------

  listDepartments() {
    return this.db.department.findMany({
      orderBy: { name: 'asc' },
      include: {
        manager: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { employees: true } },
      },
    });
  }

  async createDepartment(dto: CreateDepartmentDto) {
    try {
      return await this.db.department.create({
        data: tenantCreateData({ name: dto.name, managerId: dto.managerId }),
      });
    } catch (error) {
      throw this.mapUnique(error, 'Department already exists');
    }
  }

  async deleteDepartment(id: string) {
    const inUse = await this.db.employee.count({ where: { departmentId: id } });
    if (inUse > 0) {
      throw new ConflictException(`${inUse} employee(s) still assigned`);
    }
    await this.db.department.delete({ where: { id } });
    return { success: true };
  }

  // -------------------------------------------------------------------------
  // Employees
  // -------------------------------------------------------------------------

  async listEmployees(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.EmployeeWhereInput = {
      OR: q.search
        ? [
            { firstName: contains(q.search) },
            { lastName: contains(q.search) },
            { email: contains(q.search) },
          ]
        : undefined,
      status: query.status ? (String(query.status) as EmployeeStatus) : undefined,
      departmentId: query.departmentId ? String(query.departmentId) : undefined,
    };
    const [total, rows] = await Promise.all([
      this.db.employee.count({ where }),
      this.db.employee.findMany({
        where,
        orderBy: [{ firstName: 'asc' }],
        ...skipTake(q),
        include: {
          department: { select: { id: true, name: true } },
          user: { select: { id: true, email: true } },
          manages: { select: { id: true, name: true } },
        },
      }),
    ]);
    return { rows, total, query: q };
  }

  async createEmployee(dto: CreateEmployeeDto) {
    if (dto.userId) {
      const linked = await this.baseUserLinked(dto.userId);
      if (linked) throw new ConflictException('User already has an employee record');
    }
    const employee = await this.db.employee.create({
      data: tenantCreateData({
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email?.toLowerCase(),
        phone: dto.phone,
        departmentId: dto.departmentId,
        jobTitle: dto.jobTitle,
        employmentType: dto.employmentType,
        salary: dto.salary,
        userId: dto.userId,
      }),
      include: {
        department: { select: { id: true, name: true } },
        user: { select: { id: true, email: true } },
      },
    });
    void this.audit.log({
      action: 'EMPLOYEE_CREATED',
      entityType: 'Employee',
      entityId: employee.id,
    });
    return employee;
  }

  private baseUserLinked(userId: string): Promise<boolean> {
    return this.db.employee
      .findFirst({ where: { userId }, select: { id: true } })
      .then((r) => r !== null);
  }

  async updateEmployee(
    id: string,
    dto: { departmentId?: string; jobTitle?: string; status?: EmployeeStatus; salary?: number },
  ) {
    this.must(await this.db.employee.findUnique({ where: { id }, select: { id: true } }), 'Employee');
    return this.db.employee.update({
      where: { id },
      data: {
        departmentId: dto.departmentId,
        jobTitle: dto.jobTitle,
        status: dto.status,
        salary: dto.salary,
      },
      include: { department: { select: { id: true, name: true } } },
    });
  }

  /** Headcount by status for the people dashboard. */
  async headcount() {
    const grouped = await this.db.employee.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    const byDepartment = await this.db.department.findMany({
      select: { name: true, _count: { select: { employees: true } } },
      orderBy: { name: 'asc' },
    });
    return {
      byStatus: grouped.map((g) => ({ status: g.status, count: g._count._all })),
      byDepartment: byDepartment.map((d) => ({
        department: d.name,
        count: d._count.employees,
      })),
    };
  }

  // -------------------------------------------------------------------------
  // Hiring pipeline
  // -------------------------------------------------------------------------

  async listJobOpenings(query: Record<string, unknown>) {
    const where: Prisma.JobOpeningWhereInput = {
      status: query.status ? (String(query.status) as JobOpeningStatus) : undefined,
    };
    return this.db.jobOpening.findMany({
      where,
      orderBy: { openedAt: 'desc' },
      include: {
        department: { select: { id: true, name: true } },
        _count: { select: { applications: true } },
      },
    });
  }

  async createJobOpening(dto: CreateJobOpeningDto) {
    const opening = await this.db.jobOpening.create({
      data: tenantCreateData({
        title: dto.title,
        description: dto.description,
        departmentId: dto.departmentId,
        targetHireDate: dto.targetHireDate
          ? new Date(dto.targetHireDate)
          : undefined,
      }),
    });
    void this.audit.log({
      action: 'JOB_OPENING_CREATED',
      entityType: 'JobOpening',
      entityId: opening.id,
      metadata: { title: dto.title },
    });
    return opening;
  }

  async updateJobOpening(
    id: string,
    dto: { status?: JobOpeningStatus; targetHireDate?: string; description?: string },
  ) {
    this.must(
      await this.db.jobOpening.findUnique({ where: { id }, select: { id: true } }),
      'Job opening',
    );
    return this.db.jobOpening.update({
      where: { id },
      data: {
        status: dto.status,
        description: dto.description,
        targetHireDate:
          dto.targetHireDate === undefined
            ? undefined
            : new Date(dto.targetHireDate),
        closedAt: dto.status === 'CLOSED' ? new Date() : undefined,
      },
      include: { department: { select: { id: true, name: true } } },
    });
  }

  async listCandidates(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.CandidateWhereInput = {
      OR: q.search
        ? [
            { firstName: contains(q.search) },
            { lastName: contains(q.search) },
            { email: contains(q.search) },
          ]
        : undefined,
    };
    const [total, rows] = await Promise.all([
      this.db.candidate.count({ where }),
      this.db.candidate.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
        include: { applications: { select: { stage: true, jobOpening: { select: { title: true } } } } },
      }),
    ]);
    return { rows, total, query: q };
  }

  async createCandidate(dto: CreateCandidateDto) {
    return this.db.candidate.create({
      data: tenantCreateData({
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email.toLowerCase(),
        phone: dto.phone,
        resumeUrl: dto.resumeUrl,
        linkedinUrl: dto.linkedinUrl,
        summary: dto.summary,
        source: dto.source,
      }),
    });
  }

  /** Moves an application through the funnel; terminal stages stamp decidedAt. */
  async updateApplicationStage(
    id: string,
    stage: ApplicationStage,
    rating?: number,
    notes?: string,
  ) {
    this.must(
      await this.db.application.findUnique({ where: { id }, select: { id: true } }),
      'Application',
    );
    const terminal =
      stage === ApplicationStage.HIRED || stage === ApplicationStage.REJECTED;
    const application = await this.db.application.update({
      where: { id },
      data: {
        stage,
        rating,
        notes,
        decidedAt: terminal ? new Date() : null,
      },
      include: {
        candidate: { select: { id: true, firstName: true, lastName: true } },
        jobOpening: { select: { id: true, title: true } },
      },
    });

    if (stage === ApplicationStage.HIRED) {
      void this.audit.log({
        action: 'CANDIDATE_HIRED',
        entityType: 'Application',
        entityId: id,
        metadata: { role: application.jobOpening.title },
      });
    }
    return application;
  }

  /** Applies a candidate to an opening; duplicate applications are refused. */
  async apply(candidateId: string, jobOpeningId: string) {
    const candidate = await this.db.candidate.findUnique({
      where: { id: candidateId },
      select: { id: true },
    });
    this.must(candidate, 'Candidate');

    const opening = await this.db.jobOpening.findUnique({
      where: { id: jobOpeningId },
      select: { id: true, status: true },
    });
    this.must(opening, 'Job opening');
    if (opening!.status !== JobOpeningStatus.OPEN) {
      throw new ConflictException('Job opening is not open for applications');
    }

    const existing = await this.db.application.findFirst({
      where: { candidateId, jobOpeningId },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('Candidate already applied to this opening');
    }

    return this.db.application.create({
      data: tenantCreateData({ candidateId, jobOpeningId }),
      include: {
        candidate: { select: { id: true, firstName: true, lastName: true } },
        jobOpening: { select: { id: true, title: true } },
      },
    });
  }

  private must<T>(row: T | null | undefined, label: string): T {
    if (!row) throw new NotFoundException(`${label} not found`);
    return row;
  }

  private mapUnique(error: unknown, message: string): unknown {
    const code = (error as { code?: string })?.code;
    return code === 'P2002'
      ? new ConflictException(message)
      : (error as Error);
  }
}
