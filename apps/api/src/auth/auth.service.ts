import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OrgRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';

import type { Env } from '../env/validate-env';
import { AuditService } from '../common/audit/audit.service';
import { MAILER } from '../common/mailer/mailer.module';
import type { Mailer } from '../common/mailer/mailer.interface';
import { PrismaService } from '../prisma/prisma.service';
import { requireTenantContext } from '../tenancy/tenant-context';
import type { RegisterDto, LoginDto } from './dto/auth.dto';

export const REFRESH_COOKIE = 'bos_rt';

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'org'
  );
}

export interface TokenPairResult {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  /** Used to equalize timing when the account does not exist. */
  private static dummyHash: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
    private readonly audit: AuditService,
    @Inject(MAILER) private readonly mailer: Mailer,
  ) {}

  // -------------------------------------------------------------------------
  // Registration / login
  // -------------------------------------------------------------------------

  async register(
    dto: RegisterDto,
    ip?: string,
  ): Promise<{ userId: string; organizationId: string }> {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await argon2.hash(dto.password);
    let result!: { userId: string; organizationId: string };

    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: dto.email.toLowerCase(),
          name: dto.name,
          passwordHash,
        },
      });

      const slug = await this.uniqueSlug(tx, dto.organizationName);
      const organization = await tx.organization.create({
        data: { name: dto.organizationName, slug },
      });

      await tx.organizationMember.create({
        data: {
          userId: user.id,
          organizationId: organization.id,
          role: OrgRole.OWNER,
        },
      });

      const verify = this.createTokenMaterial(48); // 24h window applied below
      await tx.user.update({
        where: { id: user.id },
        data: {
          emailVerifyTokenHash: sha256(verify.raw),
          emailVerifyTokenExpires: new Date(Date.now() + 24 * 3600_000),
        },
      });

      void this.mailer.send({
        to: user.email,
        subject: 'Verify your BusinessOS AI account',
        body: `Welcome to BusinessOS AI.\n\nVerify your email:\n${this.appOrigin()}/verify-email?token=${verify.raw}\n\nThis link expires in 24 hours.`,
      });

      result = { userId: user.id, organizationId: organization.id };

      await this.audit.logSystem({
        action: 'AUTH_REGISTER',
        source: 'USER',
        organizationId: organization.id,
        actorUserId: user.id,
        metadata: { email: user.email, organization: organization.name },
        ip,
      });
    });

    return result;
  }

  async login(
    dto: LoginDto,
    ip?: string,
  ): Promise<TokenPairResult & { role: OrgRole; organizationId: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
      select: { id: true, passwordHash: true },
    });

    const ok = await this.verifyPassword(user?.passwordHash, dto.password);
    if (!user || !ok) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId: user.id },
      orderBy: { id: 'asc' },
      select: { organizationId: true, role: true },
    });
    if (!membership) {
      throw new ForbiddenException('Account is not linked to an organization');
    }

    await this.audit.logSystem({
      action: 'AUTH_LOGIN_SUCCESS',
      organizationId: membership.organizationId,
      actorUserId: user.id,
      ip,
    });

    return {
      ...(await this.issueTokens({
        sub: user.id,
        org: membership.organizationId,
      })),
      role: membership.role,
      organizationId: membership.organizationId,
    };
  }

  // -------------------------------------------------------------------------
  // Refresh / logout / org switching
  // -------------------------------------------------------------------------

  async refresh(rawRefreshToken: string): Promise<TokenPairResult> {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(rawRefreshToken) },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        revokedAt: true,
      },
    });

    if (!stored || stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Session expired — sign in again');
    }

    if (stored.revokedAt) {
      // Reuse of a rotated token ⇒ treat as compromise: kill every session.
      await this.prisma.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const member = await this.prisma.organizationMember.findFirst({
        where: { userId: stored.userId },
        select: { organizationId: true },
      });
      if (member) {
        await this.audit.logSystem({
          action: 'AUTH_REFRESH_REUSE_DETECTED',
          organizationId: member.organizationId,
          actorUserId: stored.userId,
          source: 'SYSTEM',
        });
      }
      throw new UnauthorizedException('Session no longer valid');
    }

    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId: stored.userId },
      orderBy: { id: 'asc' },
      select: { organizationId: true },
    });
    if (!membership) throw new ForbiddenException();

    // Rotation: retire the presented token, mint a fresh pair.
    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });
    return this.issueTokens({ sub: stored.userId, org: membership.organizationId });
  }

  async logout(rawRefreshToken: string | undefined, ip?: string): Promise<void> {
    if (!rawRefreshToken) return;

    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(rawRefreshToken) },
      select: { id: true, userId: true, revokedAt: true },
    });
    if (!stored) return;

    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    const member = await this.prisma.organizationMember.findFirst({
      where: { userId: stored.userId },
      select: { organizationId: true },
    });
    await this.audit.logSystem({
      action: 'AUTH_LOGOUT',
      organizationId: member?.organizationId,
      actorUserId: stored.userId,
      ip,
    });
  }

  async switchOrganization(
    organizationId: string,
  ): Promise<TokenPairResult> {
    const ctx = requireTenantContext();
    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId: ctx.userId, organizationId },
      select: { organizationId: true, role: true },
    });
    if (!membership) throw new ForbiddenException('Not a member of that organization');

    await this.audit.log({
      action: 'ORG_SWITCHED',
      entityType: 'Organization',
      entityId: organizationId,
      metadata: { newRole: membership.role },
    });

    return this.issueTokens({
      sub: ctx.userId,
      org: membership.organizationId,
    });
  }

  // -------------------------------------------------------------------------
  // Email verification / password reset
  // -------------------------------------------------------------------------

  async forgotPassword(email: string): Promise<void> {
    // Always returns silently — never reveal whether an account exists.
    const user = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: { id: true, email: true },
    });
    if (!user) return;

    const reset = this.createTokenMaterial(24); // 1h window applied below
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordResetTokenHash: sha256(reset.raw),
        passwordResetTokenExpires: new Date(Date.now() + 3600_000),
      },
    });

    void this.mailer.send({
      to: user.email,
      subject: 'Reset your BusinessOS AI password',
      body: `Reset your password:\n${this.appOrigin()}/reset-password?token=${reset.raw}\n\nIf you did not request this, ignore this email.`,
    });

    const member = await this.prisma.organizationMember.findFirst({
      where: { userId: user.id },
      select: { organizationId: true },
    });
    await this.audit.logSystem({
      action: 'AUTH_PASSWORD_RESET_REQUESTED',
      organizationId: member?.organizationId,
      actorUserId: user.id,
    });
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: {
        passwordResetTokenHash: sha256(token),
        passwordResetTokenExpires: { gt: new Date() },
      },
      select: { id: true },
    });
    if (!user) {
      throw new UnauthorizedException('Reset link is invalid or has expired');
    }

    const passwordHash = await argon2.hash(newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordResetTokenHash: null,
          passwordResetTokenExpires: null,
        },
      }),
      // Invalidate every session — a password reset kills all devices.
      this.prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    const member = await this.prisma.organizationMember.findFirst({
      where: { userId: user.id },
      select: { organizationId: true },
    });
    await this.audit.logSystem({
      action: 'AUTH_PASSWORD_RESET',
      organizationId: member?.organizationId,
      actorUserId: user.id,
    });
  }

  async verifyEmail(token: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: {
        emailVerifyTokenHash: sha256(token),
        emailVerifyTokenExpires: { gt: new Date() },
      },
      select: { id: true, emailVerifiedAt: true },
    });
    if (!user) {
      throw new UnauthorizedException('Verification link is invalid or has expired');
    }
    if (!user.emailVerifiedAt) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date(), emailVerifyTokenHash: null },
      });
    }
  }

  async resendVerificationEmail(): Promise<void> {
    const ctx = requireTenantContext();
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: ctx.userId },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
    if (user.emailVerifiedAt) return;

    const verify = this.createTokenMaterial(24);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerifyTokenHash: sha256(verify.raw),
        emailVerifyTokenExpires: new Date(Date.now() + 24 * 3600_000),
      },
    });
    void this.mailer.send({
      to: user.email,
      subject: 'Verify your BusinessOS AI account',
      body: `Verify your email:\n${this.appOrigin()}/verify-email?token=${verify.raw}`,
    });
  }

  async profile(): Promise<{
    id: string;
    email: string;
    name: string;
    emailVerified: boolean;
    role: OrgRole;
    organization: { id: string; name: string; slug: string; currency: string; plan: string };
    memberships: Array<{ organizationId: string; organizationName: string; role: OrgRole }>;
  }> {
    const ctx = requireTenantContext();
    const [user, memberships] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: ctx.userId },
        select: {
          id: true,
          email: true,
          name: true,
          emailVerifiedAt: true,
        },
      }),
      this.prisma.organizationMember.findMany({
        where: { userId: ctx.userId },
        select: {
          role: true,
          organizationId: true,
          organization: { select: { id: true, name: true, slug: true } },
        },
      }),
    ]);

    const current =
      memberships.find((m) => m.organizationId === ctx.organizationId) ??
      memberships[0]!;

    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: current.organizationId },
      select: { id: true, name: true, slug: true, currency: true, plan: true },
    });

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerifiedAt !== null,
      role: current.role,
      organization: { ...organization, plan: String(organization.plan) },
      memberships: memberships.map((m) => ({
        organizationId: m.organizationId,
        organizationName: m.organization.name,
        role: m.role,
      })),
    };
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private async issueTokens(claims: { sub: string; org: string }): Promise<TokenPairResult> {
    const accessToken = await this.jwt.signAsync(claims);

    const refreshToken = randomBytes(48).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        userId: claims.sub,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(
          Date.now() +
            this.config.get('JWT_REFRESH_TTL_SECONDS', { infer: true }) * 1000,
        ),
      },
    });

    return { accessToken, refreshToken };
  }

  private cookieMaxAge(): number {
    return this.config.get('JWT_REFRESH_TTL_SECONDS', { infer: true }) * 1000;
  }

  cookieOptions() {
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: this.config.get('NODE_ENV', { infer: true }) === 'production',
      path: '/api/v1/auth',
      maxAge: this.cookieMaxAge(),
    };
  }

  private createTokenMaterial(bytes = 32): { raw: string; hash: string } {
    const raw = randomBytes(bytes).toString('hex');
    return { raw, hash: sha256(raw) };
  }

  private appOrigin(): string {
    return this.config.get('CORS_ORIGIN', { infer: true });
  }

  private async verifyPassword(
    hash: string | undefined,
    candidate: string,
  ): Promise<boolean> {
    if (!AuthService.dummyHash) {
      AuthService.dummyHash = await argon2.hash('timing-equalizer');
    }
    try {
      return await argon2.verify(hash ?? AuthService.dummyHash, candidate);
    } catch {
      return false;
    }
  }

  private async uniqueSlug(
    tx: { organization: { findUnique(args: unknown): Promise<unknown> } },
    name: string,
  ): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = `${slugify(name)}-${randomBytes(3).toString('hex')}`;
      const clash = await tx.organization.findUnique({
        where: { slug: candidate },
        select: { id: true },
      });
      if (!clash) return candidate;
    }
    throw new ConflictException('Could not generate a unique organization slug');
  }
}
