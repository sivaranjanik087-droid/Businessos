import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { authHeader, capturingMailer, registerAccount } from './helpers';

describe('Finance workflows (e2e)', () => {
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

    // A customer to bill against.
    await post('/api/v1/crm/customers', { name: 'Finance Test Customer' }).expect(201);
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await app.close();
  });

  it('category → invoice(lines) → partial payment → full payment → PAID', async () => {
    // CRM customer id
    const customers = await get('/api/v1/crm/customers').expect(200);
    const customerId = customers.body.data.rows[0].id as string;

    // Categories
    const category = await post('/api/v1/finance/categories', {
      name: 'Office Supplies',
      kind: 'EXPENSE',
    }).expect(201);
    expect(category.body.data.kind).toBe('EXPENSE');

    // Duplicate category rejected (org-scoped unique)
    await post('/api/v1/finance/categories', {
      name: 'Office Supplies',
      kind: 'EXPENSE',
    }).expect(409);

    // Invoice with server-computed totals
    const invoice = await post('/api/v1/finance/invoices', {
      customerId,
      dueDate: new Date(Date.now() + 15 * 86400_000).toISOString(),
      taxAmount: 1800,
      lines: [
        { description: 'Consulting hours', quantity: 10, unitPrice: 5000 },
        { description: 'Support retainer', quantity: 1, unitPrice: 12000 },
      ],
    }).expect(201);
    const inv = invoice.body.data;
    expect(inv.number).toBe('INV-000001');
    expect(Number(inv.subtotal)).toBe(62000);
    expect(Number(inv.total)).toBe(63800);
    expect(inv.status).toBe('DRAFT');
    const invoiceId = inv.id as string;

    // Client-supplied fake total cannot leak through: lines drive the math.
    const tampered = await post('/api/v1/finance/invoices', {
      customerId,
      dueDate: new Date().toISOString(),
      subtotal: 1,
      total: 999999,
      lines: [{ description: 'x', quantity: 1, unitPrice: 100 }],
    }).expect(400); // unknown props rejected

    void tampered;

    // Overpay refused
    await post('/api/v1/finance/payments', {
      invoiceId,
      amount: 999999,
    }).expect(400);

    // Partial payment
    const afterPartial = await post('/api/v1/finance/payments', {
      invoiceId,
      amount: 3800,
      method: 'UPI',
      reference: 'upi-123',
    }).expect(201);
    expect(afterPartial.body.data.status).toBe('PARTIALLY_PAID');
    expect(Number(afterPartial.body.data.amountPaid)).toBe(3800);

    // Settle the rest → PAID
    const afterFull = await post('/api/v1/finance/payments', {
      invoiceId,
      amount: 60000,
    }).expect(201);
    expect(afterFull.body.data.status).toBe('PAID');

    // Paid invoice cannot be reopened
    await request(app.getHttpServer())
      .patch(`/api/v1/finance/invoices/${invoiceId}/status`)
      .set(authHeader(token))
      .send({ status: 'SENT' })
      .expect(400);

    // Paid invoice cannot be deleted
    await request(app.getHttpServer())
      .delete(`/api/v1/finance/invoices/${invoiceId}`)
      .set(authHeader(token))
      .expect(409);
  });

  it('expenses record, validate category kind, and trend aggregates monthly', async () => {
    const categories = await get('/api/v1/finance/categories?kind=EXPENSE').expect(200);
    const categoryId = categories.body.data[0].id as string;

    await post('/api/v1/finance/expenses', {
      categoryId,
      amount: 25000.5,
      vendorName: 'Chandak Interiors',
      isRecurring: true,
      recurrenceInterval: 'MONTHLY',
    }).expect(201);

    // INCOME-kind category must be refused for expenses.
    const income = await post('/api/v1/finance/categories', {
      name: 'Service Revenue',
      kind: 'INCOME',
    }).expect(201);
    await post('/api/v1/finance/expenses', {
      categoryId: income.body.data.id,
      amount: 100,
    }).expect(400);

    const trend = await get('/api/v1/finance/expenses/trend').expect(200);
    expect(trend.body.data).toHaveLength(6);
    const currentMonthTotal = Number(
      trend.body.data[trend.body.data.length - 1].total,
    );
    expect(currentMonthTotal).toBeGreaterThan(24000);

    const receivables = await get('/api/v1/finance/receivables').expect(200);
    expect(receivables.body.data.openCount).toBeGreaterThanOrEqual(0);
    expect(receivables.body.data.buckets).toHaveProperty('current');
  });
});
