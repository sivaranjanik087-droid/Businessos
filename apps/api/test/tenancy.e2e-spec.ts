import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

import { runWithTenantContext } from '../src/tenancy/tenant-context';
import {
  TenantContextRequiredError,
  scopeWhere,
  tenantExtension,
} from '../src/tenancy/tenant.extension';
import { registerAccount, type Session } from './helpers';

/**
 * Extension isolation contract, exercised against real Postgres.
 *
 * The spec constructs its OWN extended client from the modules it imports
 * directly, so the AsyncLocalStorage instance is guaranteed to be shared
 * between the wrapper and the extension regardless of how the Nest app
 * graph resolves modules.
 */
(process.env.TEST_REQUIRE_DB === 'true' ? describe : describe.skip)(
  'Tenant isolation (e2e)',
  () => {
    let app: INestApplication;
    let base: InstanceType<typeof PrismaClient>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let scoped: any;
    const ctxOf = (session: Session, userId = 'u-test') => ({
      userId,
      organizationId: session.organizationId,
      role: 'ADMIN' as const,
    });

    beforeAll(async () => {
      // Harness app only to provision two isolated organizations.
      const { Test } = await import('@nestjs/testing');
      const { AppModule } = await import('../src/app.module');
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      app = moduleRef.createNestApplication();
      app.setGlobalPrefix('api/v1');
      await app.init();
      // Lazy-init after Nest's ConfigModule has loaded .env into process.env.
      base = new PrismaClient();
      scoped = base.$extends(tenantExtension);
    });

    afterAll(async () => {
      await base.$disconnect();
      await app.close();
    });

    it('forces creates into the caller org and hides foreign rows', async () => {
      const orgA = await registerAccount(app);
      const orgB = await registerAccount(app);

      try {
        // NOTE: every awaited Prisma call happens INSIDE runWithTenantContext —
        // a PrismaPromise only executes on first `.then()`, so awaiting the
        // wrapper's return value from outside would lose the ALS store.
        await runWithTenantContext(ctxOf(orgA), async () => {
          // Claims to belong to org B…
          const customer = await scoped.customer.create({
            data: {
              name: 'Cross-Tenant Liar',
              organizationId: orgB.organizationId,
            } as never,
            select: { id: true, organizationId: true },
          });

          // …but lands in org A.
          expect(customer.organizationId).toBe(orgA.organizationId);

          await expect(
            scoped.customer.findUnique({
              where: { id: customer.id },
              select: { id: true },
            }),
          ).resolves.not.toBeNull();

          await runWithTenantContext(ctxOf(orgB), async () => {
            await expect(
              scoped.customer.findUnique({
                where: { id: customer.id },
                select: { id: true },
              }),
            ).resolves.toBeNull();

            await expect(
              scoped.customer.updateMany({
                where: { id: customer.id },
                data: { name: 'Hacked' },
              }),
            ).resolves.toMatchObject({ count: 0 });

            await expect(
              scoped.customer.delete({ where: { id: customer.id } }),
            ).rejects.toBeTruthy();
          });

          // The row survived all cross-org attacks intact.
          const intact = await base.customer.findUnique({
            where: { id: customer.id },
            select: { name: true },
          });
          expect(intact?.name).toBe('Cross-Tenant Liar');

          await base.customer.delete({ where: { id: customer.id } });
        });
      } finally {
        await base.organization.deleteMany({
          where: { id: { in: [orgA.organizationId, orgB.organizationId] } },
        });
        await base.user.deleteMany({
          where: { email: { in: [orgA.email, orgB.email] } },
        });
      }
    }, 20_000);
    it('refuses tenant models when no context exists', async () => {
      await expect(scoped.customer.findMany()).rejects.toBeInstanceOf(
        TenantContextRequiredError,
      );
    });

    it('scopeWhere preserves caller filters as an AND branch', () => {
      expect(scopeWhere({ status: 'ACTIVE' }, 'org-1')).toEqual({
        AND: [{ status: 'ACTIVE' }, { organizationId: 'org-1' }],
      });
      expect(scopeWhere(undefined, 'org-1')).toEqual({
        organizationId: 'org-1',
      });
      expect(scopeWhere({ organizationId: 'org-1' }, 'org-1')).toEqual({
        organizationId: 'org-1',
      });
    });
  },
);

