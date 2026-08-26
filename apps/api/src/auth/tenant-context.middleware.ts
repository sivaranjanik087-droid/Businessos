import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { NextFunction, Request, Response } from 'express';

import { PrismaService } from '../prisma/prisma.service';
import { runWithTenantContext } from '../tenancy/tenant-context';

interface AccessClaims {
  sub: string;
  org?: string;
}

/**
 * Resolves the caller's identity and active membership, then wraps the entire
 * downstream pipeline in the AsyncLocalStorage tenant scope so every service
 * (and the Prisma extension) can resolve it.
 *
 * The role is loaded from the database on every request — token claims are
 * never trusted for authorization, so role changes take effect immediately.
 */
@Injectable()
export class TenantContextMiddleware implements NestMiddleware {
  private readonly logger = new Logger(TenantContextMiddleware.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      next();
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    let claims: AccessClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessClaims>(token);
    } catch {
      // Invalid/expired token → anonymous context; guards return 401.
      next();
      return;
    }

    try {
      const memberships = await this.prisma.organizationMember.findMany({
        where: { userId: claims.sub },
        select: { organizationId: true, role: true },
      });

      if (memberships.length === 0) {
        // Authenticated user with no org (should not happen post-onboarding)
        res.locals.authUserId = claims.sub;
        next();
        return;
      }

      const active =
        memberships.find((m) => m.organizationId === claims.org) ??
        memberships[0]!;

      runWithTenantContext(
        {
          userId: claims.sub,
          organizationId: active.organizationId,
          role: active.role,
        },
        () => next(),
      );
    } catch (error) {
      this.logger.error(
        `Failed to resolve tenant context: ${error instanceof Error ? error.message : String(error)}`,
      );
      next();
    }
  }
}
