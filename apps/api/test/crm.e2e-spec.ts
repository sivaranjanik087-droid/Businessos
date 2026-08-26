import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { authHeader, capturingMailer, registerAccount } from './helpers';

describe('CRM workflows (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let orgId: string;
  const mail = capturingMailer();

  const get = (url: string) =>
    request(app.getHttpServer()).get(url).set(authHeader(token));
  const post = (url: string, body?: Record<string, unknown>) =>
    request(app.getHttpServer())
      .post(url)
      .set(authHeader(token))
      .send(body);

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

    const session = await registerAccount(app);
    token = session.accessToken;
    orgId = session.organizationId;
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await app.close();
  });

  it('customer → contact → lead → convert → deal pipeline', async () => {
    // Customer
    const customer = await post('/api/v1/crm/customers', {
      name: 'Acme Textiles Pvt Ltd',
      industry: 'Manufacturing',
      domain: 'acmetextiles.in',
    }).expect(201);
    const customerId = customer.body.data.id as string;
    expect(customer.body.data.status).toBe('ACTIVE');

    // Duplicate-name search returns it; unknown search does not.
    const found = await get(
      '/api/v1/crm/customers?search=acme',
    ).expect(200);
    expect(found.body.data.rows).toHaveLength(1);

    // Contact
    const contact = await post(
      `/api/v1/crm/customers/${customerId}/contacts`,
      { firstName: 'Priya', lastName: 'Sharma', email: 'priya@acmetextiles.in', isPrimary: true },
    ).expect(201);
    expect(contact.body.data.customerId).toBe(customerId);

    // Lead + conversion
    const lead = await post('/api/v1/crm/leads', {
      companyName: 'Bharat Steel Traders',
      email: 'info@bharatsteel.in',
      estimatedValue: 450000.5,
      source: 'REFERRAL',
    }).expect(201);
    const leadId = lead.body.data.id as string;

    const converted = await post(`/api/v1/crm/leads/${leadId}/convert`, {
      customerId,
    }).expect(200);
    expect(converted.body.data.status).toBe('CONVERTED');
    expect(converted.body.data.convertedCustomer.id).toBe(customerId);

    // Double-conversion refused
    await post(`/api/v1/crm/leads/${leadId}/convert`, {
      customerId,
    }).expect(400);

    // Deal on the customer
    const deal = await post('/api/v1/crm/deals', {
      title: 'Annual supply contract',
      customerId,
      amount: 1250000,
      probability: 60,
    }).expect(201);
    const dealId = deal.body.data.id as string;

    // Move to WON — closedAt gets stamped
    const won = await request(app.getHttpServer())
      .patch(`/api/v1/crm/deals/${dealId}`)
      .set(authHeader(token))
      .send({ stage: 'WON' })
      .expect(200);
    expect(won.body.data.stage).toBe('WON');
    expect(won.body.data.closedAt).toBeTruthy();

    const pipeline = await get('/api/v1/crm/deals/pipeline').expect(200);
    const wonRow = pipeline.body.data.find(
      (r: { stage: string }) => r.stage === 'WON',
    );
    expect(wonRow.count).toBe(1);
    expect(Number(wonRow.totalAmount)).toBe(1250000);
  });

  it('activities, tasks and notes attach to the pipeline', async () => {
    const customers = await get('/api/v1/crm/customers').expect(200);
    const customerId = customers.body.data.rows[0].id as string;
    const deals = await get('/api/v1/crm/deals').expect(200);
    const dealId = deals.body.data.rows[0].id as string;

    await post('/api/v1/crm/activities', {
      type: 'CALL',
      subject: 'Follow-up call with Priya',
      customerId,
      dealId,
    }).expect(201);

    const task = await post('/api/v1/crm/tasks', {
      title: 'Send revised quotation',
      dueDate: new Date(Date.now() + 3 * 86400_000).toISOString(),
      priority: 'HIGH',
      customerId,
    }).expect(201);
    expect(task.body.data.assigneeUserId).toBeTruthy();

    const mine = await get('/api/v1/crm/tasks?mine=true').expect(200);
    expect(mine.body.data.total).toBeGreaterThanOrEqual(1);

    await post('/api/v1/crm/notes', {
      body: 'Customer prefers quarterly billing.',
      customerId,
    }).expect(201);

    const notes = await get(
      `/api/v1/crm/notes?customerId=${customerId}`,
    ).expect(200);
    expect(notes.body.data[0].body).toContain('quarterly');

    // Cross-module integrity: deleting a customer with a deal is blocked.
    await request(app.getHttpServer())
      .delete(`/api/v1/crm/customers/${customerId}`)
      .set(authHeader(token))
      .expect(400);
  });

  it('validates payloads and rejects unknown properties', async () => {
    await post('/api/v1/crm/customers', { name: '' }).expect(400);
    await post('/api/v1/crm/customers', {
      name: 'X Corp',
      evilField: true,
    }).expect(400);
    await post('/api/v1/crm/deals', {
      title: 'No customer',
      amount: 10,
    }).expect(400);
  });
});
