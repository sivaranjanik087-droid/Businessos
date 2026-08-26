import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { authHeader, capturingMailer, registerAccount } from './helpers';

describe('Analytics dashboard (e2e)', () => {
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

  it('aggregates rollups across seeded domains', async () => {
    // Seed: customer
    const customer = await post('/api/v1/crm/customers', {
      name: 'Analytics Customer',
    }).expect(201);
    const customerId = customer.body.data.id as string;

    // Seed: one open deal, one won deal
    await post('/api/v1/crm/deals', {
      customerId,
      title: 'Open pipeline deal',
      amount: 5000,
      expectedCloseDate: new Date(Date.now() + 10 * 86400_000).toISOString(),
    }).expect(201);
    await post('/api/v1/crm/deals', {
      customerId,
      title: 'Won deal',
      amount: 2000,
    }).expect(201);
    const deals = await get('/api/v1/crm/deals').expect(200);
    const wonDealId = deals.body.data.rows.find(
      (d: { title: string }) => d.title === 'Won deal',
    ).id as string;
    await request(app.getHttpServer())
      .patch(`/api/v1/crm/deals/${wonDealId}`)
      .set(authHeader(token))
      .send({ stage: 'WON' })
      .expect(200);

    // Seed: invoice fully paid → revenue
    const inv = await post('/api/v1/finance/invoices', {
      customerId,
      dueDate: new Date(Date.now() + 7 * 86400_000).toISOString(),
      taxAmount: '0',
      lines: [
        { description: 'Analytics retainer', quantity: 1, unitPrice: '1200.00' },
      ],
    }).expect(201);
    const invoiceId = inv.body.data.id as string;
    await post('/api/v1/finance/payments', {
      invoiceId,
      amount: 1200,
      method: 'BANK_TRANSFER',
    }).expect(201);

    // Dashboard numbers
    const dash = await get('/api/v1/analytics/dashboard').expect(200);
    const body = dash.body.data;
    expect(body.sales.wonThisMonth.count).toBe(1);
    expect(Number(body.sales.wonThisMonth.value)).toBe(2000);
    expect(
      Number(body.finance.revenueMonthToDate),
    ).toBeGreaterThanOrEqual(1200);
    expect(body.support.openTickets).toBe(0);
    expect(Array.isArray(body.insights)).toBe(true);
  });
});
