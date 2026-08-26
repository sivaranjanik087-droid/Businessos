import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { authHeader, capturingMailer, registerAccount } from './helpers';

describe('Support workflows (e2e)', () => {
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

    await post('/api/v1/crm/customers', { name: 'Support Customer' }).expect(201);
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await app.close();
  });

  it('ticket lifecycle with SLA clock and comments', async () => {
    const customers = await get('/api/v1/crm/customers').expect(200);
    const customerId = customers.body.data.rows[0].id as string;

    // Urgent ticket gets the tightest SLA (4h)
    const ticket = await post('/api/v1/support/tickets', {
      customerId,
      subject: 'Production line halted - urgent',
      description:
        'The conveyor belt stopped after the power fluctuation this morning.',
      priority: 'URGENT',
      category: 'Hardware',
    }).expect(201);
    const t = ticket.body.data;
    expect(t.number).toBe('TK-00001');
    expect(t.status).toBe('OPEN');

    const slaHours =
      (new Date(t.slaDueAt).getTime() - new Date(t.createdAt).getTime()) / 3600_000;
    expect(Math.round(slaHours)).toBe(4);

    // Assign → ASSIGNED
    const assigned = await request(app.getHttpServer())
      .patch(`/api/v1/support/tickets/${t.id}`)
      .set(authHeader(token))
      .send({ assigneeUserId: 'me', status: 'ASSIGNED' })
      .expect(200);
    void assigned;

    // Comments thread
    await post(`/api/v1/support/tickets/${t.id}/comments`, {
      body: 'Engineer dispatched to site.',
      isInternal: false,
    }).expect(201);
    await post(`/api/v1/support/tickets/${t.id}/comments`, {
      body: 'Customer is on a quarterly plan — prioritize.',
      isInternal: true,
    }).expect(201);

    const detail = await get(`/api/v1/support/tickets/${t.id}`).expect(200);
    expect(detail.body.data.comments).toHaveLength(2);
    expect(detail.body.data.comments[0].body).toContain('dispatched');

    // Resolve stamps resolvedAt
    const resolved = await request(app.getHttpServer())
      .patch(`/api/v1/support/tickets/${t.id}`)
      .set(authHeader(token))
      .send({ status: 'RESOLVED' })
      .expect(200);
    expect(resolved.body.data.resolvedAt).toBeTruthy();

    // Second ticket for queue stats
    await post('/api/v1/support/tickets', {
      customerId,
      subject: 'Invoice copy needed for March',
      description: 'Please resend the March invoice to accounts@customer.in',
      priority: 'LOW',
    }).expect(201);

    const stats = await get('/api/v1/support/queue-stats').expect(200);
    expect(stats.body.data.openByPriority.length).toBeGreaterThanOrEqual(1);
    expect(stats.body.data.resolvedLast7Days).toBeGreaterThanOrEqual(1);

    // Overdue filter endpoint responds
    await get('/api/v1/support/tickets?overdue=true').expect(200);
  });
});
