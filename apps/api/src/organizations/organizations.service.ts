import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { createHash } from 'node:crypto';

import type { Env } from '../env/validate-env';
import { AuditService } from '../common/audit/audit.service';
import { MAILER } from '../common/mailer/mailer.module';
import type { Mailer } from '../common/mailer/mailer.interface';
import { PrismaService } from '../prisma/prisma.service';
import type { TenantPrismaClient } from '../prisma/prisma.service';
import { TENANT_DB } from '../prisma/prisma.service';
import type { TenantContext } from '../tenancy/tenant-context';
import type { InvitationRequestDto } from '../auth/dto/auth.dto';
import type { AcceptInvitationDto, UpdateOrganizationDto } from './dto/organizations.dto';

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

const INVITE_TTL_MS = 7 * 24 * 3600_000;

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly basePrisma: PrismaService,
    @Inject(TENANT_DB) private readonly db: TenantPrismaClient,
    private readonly config: ConfigService<Env, true>,
    private readonly audit: AuditService,
    @Inject(MAILER) private readonly mailer: Mailer,
  ) {}

  // ---------------------------------------------------------------------------
  // Current-organization reads (tenant client — auto-scoped)
  // ---------------------------------------------------------------------------

  async getActive(organizationId: string) {
    const org = await this.db.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        name: true,
        slug: true,
        plan: true,
        currency: true,
        createdAt: true,
      },
    });
    if (!org) throw new NotFoundException();
    return org;
  }

  async updateOrganization(dto: UpdateOrganizationDto, organizationId: string) {
    const existing = await this.db.organization.findUnique({ where: { id: organizationId } });
    if (!existing) throw new NotFoundException();

    if (dto.slug && dto.slug !== existing.slug) {
      const slugTaken = await this.db.organization.findUnique({ where: { slug: dto.slug } });
      if (slugTaken) throw new ConflictException('Slug already taken');
    }

    const updated = await this.db.organization.update({
      where: { id: organizationId },
      data: { name: dto.name, slug: dto.slug, currency: dto.currency },
      select: { id: true, name: true, slug: true, currency: true, plan: true },
    });

    void this.audit.log({
      action: 'ORG_SETTINGS_UPDATED',
      entityType: 'Organization',
      entityId: organizationId,
      metadata: { changes: Object.keys(dto).filter((k) => dto[k as keyof UpdateOrganizationDto] !== undefined) },
    });

    return updated;
  }

  async listMembers() {
    return this.db.organizationMember.findMany({
      select: {
        id: true,
        role: true,
        user: {
          select: { id: true, name: true, email: true, emailVerifiedAt: true },
        },
      },
      orderBy: { user: { name: 'asc' } },
    });
  }

  async listInvitations() {
    return this.db.invitation.findMany({
      where: { acceptedAt: null },
      select: {
        id: true,
        email: true,
        role: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ---------------------------------------------------------------------------
  // Invitations
  // ---------------------------------------------------------------------------

  async invite(dto: InvitationRequestDto, ctx: TenantContext) {
    const email = dto.email.toLowerCase();

    const [inviter, user, pendingInOrg] = await Promise.all([
      this.basePrisma.user.findUnique({
        where: { id: ctx.userId },
        select: { name: true },
      }),
      // Base client on purpose: User/OrganizationMember lookups here are
      // explicit-org checks, not tenant-scoped business reads.
      this.basePrisma.user.findUnique({
        where: { email },
        select: { id: true },
      }),
      this.db.invitation.findFirst({
        where: { email, acceptedAt: null },
        select: { id: true },
      }),
    ]);

    if (user) {
      const alreadyMember = await this.basePrisma.organizationMember.findFirst({
        where: { userId: user.id, organizationId: ctx.organizationId },
        select: { id: true },
      });
      if (alreadyMember) {
        throw new ConflictException('This user is already a member');
      }
    }
    if (pendingInOrg) {
      throw new ConflictException('An invitation is already pending for this email');
    }

    const raw = randomBytes(32).toString('hex');
    const invitation = await this.db.invitation.create({
      data: {
        // Type-level requirement; the extension would force the same value
        // at runtime even if this were a lie.
        organizationId: ctx.organizationId,
        email,
        role: dto.role ?? 'EMPLOYEE',
        tokenHash: sha256(raw),
        invitedById: ctx.userId,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
      select: { id: true, email: true, role: true, expiresAt: true },
    });

    void this.mailer.send({
      to: email,
      subject: "You're invited to join a team on BusinessOS AI",
      body: [
        `${inviter?.name ?? 'A teammate'} invited you to collaborate.`,
        '',
        `Accept your invitation:`,
        `${this.appOrigin()}/accept-invitation?token=${raw}`,
        '',
        'This link expires in 7 days.',
      ].join('\n'),
    });

    void this.audit.log({
      action: 'ORG_INVITATION_SENT',
      entityType: 'Invitation',
      entityId: invitation.id,
      metadata: { email, role: invitation.role },
    });

    // The raw token travels only through the (console-logged) email —
    // it is never returned by the API.
    return invitation;
  }

  /**
   * Cross-organization BY DESIGN: the accepting user's active context points
   * at their *current* org, while the invitation lives in the *target* org.
   * Every statement therefore uses the base client with explicit ids, inside
   * one transaction.
   */
  async acceptInvitation(dto: AcceptInvitationDto, ctx: TenantContext) {
    const user = await this.basePrisma.user.findUnique({
      where: { id: ctx.userId },
      select: { email: true },
    });
    if (!user) throw new NotFoundException('Account not found');

    const invitation = await this.basePrisma.invitation.findUnique({
      where: { tokenHash: sha256(dto.token) },
      select: {
        id: true,
        organizationId: true,
        email: true,
        role: true,
        expiresAt: true,
        acceptedAt: true,
      },
    });

    if (!invitation || invitation.acceptedAt || invitation.expiresAt < new Date()) {
      throw new NotFoundException('Invitation is invalid, already used, or expired');
    }
    if (invitation.email !== user.email.toLowerCase()) {
      throw new ForbiddenException(
        `This invitation was sent to ${invitation.email} — sign in with that account`,
      );
    }

    const membership = await this.basePrisma.$transaction(async (tx) => {
      const created = await tx.organizationMember.create({
        data: {
          organizationId: invitation.organizationId,
          userId: ctx.userId,
          role: invitation.role,
        },
        select: { role: true },
      });
      await tx.invitation.update({
        where: { id: invitation.id },
        data: { acceptedAt: new Date() },
      });
      return created;
    });

    await this.audit.logSystem({
      action: 'ORG_INVITATION_ACCEPTED',
      organizationId: invitation.organizationId,
      actorUserId: ctx.userId,
      metadata: { role: invitation.role },
    });

    return { organizationId: invitation.organizationId, role: membership.role };
  }

  async revokeInvitation(id: string) {
    try {
      // Scoped delete: another org's invitation id resolves to nothing.
      await this.db.invitation.delete({ where: { id } });
    } catch {
      throw new NotFoundException('Invitation not found');
    }

    void this.audit.log({
      action: 'ORG_INVITATION_REVOKED',
      entityType: 'Invitation',
      entityId: id,
    });
    return { success: true };
  }

  private appOrigin(): string {
    return this.config.get('CORS_ORIGIN', { infer: true });
  }
}
