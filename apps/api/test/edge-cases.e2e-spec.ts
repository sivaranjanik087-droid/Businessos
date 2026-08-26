import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { authHeader, capturingMailer, registerAccount } from './helpers';

describe('Edge cases & security (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const mail = capturingMailer();
  let ownerToken: string;
  let ownerOrgId: string;
  let memberToken: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(mail.provides.provide)
      .useValue(mail.provides.useValue)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    await app.init();
    prisma = app.get(PrismaService);

    // Create owner account
    const owner = await registerAccount(app);
    ownerToken = owner.accessToken;
    ownerOrgId = owner.organizationId;

    // Create a second account (different org)
    const other = await registerAccount(app);

    // Create a member in owner's org via direct invite (simulated)
    const memberReg = await registerAccount(app);
    memberToken = memberReg.accessToken;

    // Cleanup
    await prisma.organization.deleteMany({
      where: { id: { in: [other.organizationId, memberReg.organizationId] } },
    });
    await prisma.user.deleteMany({
      where: { email: { in: [other.email, memberReg.email] } },
    });
  }, 30_000);

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: ownerOrgId } });
    await app.close();
  });

  // ---- Authentication ----

  describe('Authentication', () => {
    it('rejects requests with no token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/crm/customers')
        .expect(401);
    });

    it('rejects requests with invalid token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/crm/customers')
        .set('Authorization', 'Bearer invalid-token-abc')
        .expect(401);
    });

    it('rejects requests with malformed auth header', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/crm/customers')
        .set('Authorization', 'NotBearer xyz')
        .expect(401);
    });

    it('rejects registration with missing fields', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email: 'test@example.com' })
        .expect(400);
    });

    it('rejects registration with duplicate email', async () => {
      const email = `dup-${Date.now()}@test.local`;
      await registerAccount(app, { email });
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email, password: 'Sup3rSecret!pw', name: 'Dup User', organizationName: 'Dup Org' })
        .expect(409);
    });
  });

  // ---- Input Validation ----

  describe('Input validation', () => {
    it('rejects CRM customer with missing required fields', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set(authHeader(ownerToken))
        .send({})
        .expect(400);
    });

    it('rejects inventory product with negative price', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/inventory/products')
        .set(authHeader(ownerToken))
        .send({
          sku: `NEG-${Date.now()}`,
          name: 'Bad Product',
          unitPrice: -100,
          costPrice: 50,
        })
        .expect(400);
    });

    it('rejects unknown properties (whitelist validation)', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set(authHeader(ownerToken))
        .send({ name: 'Valid', unknownField: 'should be rejected' })
        .expect(400);
    });

    it('rejects HR employee creation with invalid employment type', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/hr/employees')
        .set(authHeader(ownerToken))
        .send({
          firstName: 'Test',
          lastName: 'Employee',
          employmentType: 'INVALID_TYPE',
        })
        .expect(400);
    });
  });

  // ---- RBAC ----

  describe('RBAC enforcement', () => {
    it('allows owner to create and delete CRM customers', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set(authHeader(ownerToken))
        .send({ name: 'RBAC Test Customer' })
        .expect(201);

      const customerId = created.body.data.id;

      await request(app.getHttpServer())
        .delete(`/api/v1/crm/customers/${customerId}`)
        .set(authHeader(ownerToken))
        .expect(200);
    });
  });

  // ---- Tenant isolation ----

  describe('Tenant isolation', () => {
    let crossTenantToken: string;
    let crossTenantOrgId: string;

    beforeAll(async () => {
      const cross = await registerAccount(app);
      crossTenantToken = cross.accessToken;
      crossTenantOrgId = cross.organizationId;
    });

    afterAll(async () => {
      if (crossTenantOrgId) {
        await prisma.organization.deleteMany({ where: { id: crossTenantOrgId } });
      }
    });

    it('creates a customer in Org A and hides it from Org B', async () => {
      // Create in owner org
      const created = await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set(authHeader(ownerToken))
        .send({ name: 'Secret Customer' })
        .expect(201);

      const customerId = created.body.data.id;

      // Cross-tenant org should NOT see it
      const crossList = await request(app.getHttpServer())
        .get('/api/v1/crm/customers')
        .set(authHeader(crossTenantToken))
        .expect(200);

      const ids = (crossList.body.data.rows as Array<{ id: string }>).map((r) => r.id);
      expect(ids).not.toContain(customerId);

      // Cleanup
      await request(app.getHttpServer())
        .delete(`/api/v1/crm/customers/${customerId}`)
        .set(authHeader(ownerToken))
        .expect(200);
    });
  });

  // ---- Not found handling ----

  describe('Not found handling', () => {
    it('returns 404 for non-existent CRM customer', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/crm/customers/non-existent-id-12345')
        .set(authHeader(ownerToken))
        .expect(404);
    });

    it('returns 404 for non-existent route', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/nonexistent')
        .set(authHeader(ownerToken))
        .expect(404);
    });
  });
});
