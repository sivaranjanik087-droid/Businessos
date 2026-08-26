import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { authHeader, capturingMailer, registerAccount } from './helpers';

describe('Notifications (e2e)', () => {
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
  const patch = (url: string, body?: Record<string, unknown>) =>
    request(app.getHttpServer())
      .patch(url)
      .set(authHeader(token))
      .send(body);
  const del = (url: string) =>
    request(app.getHttpServer())
      .delete(url)
      .set(authHeader(token));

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

  it('full notification lifecycle', async () => {
    // Seed 3 notifications
    await post('/api/v1/notifications', {
      type: 'LOW_STOCK',
      title: 'Widget-X below reorder',
      body: 'Current stock: 3 (reorder at 10)',
      entityType: 'StockLevel',
    }).expect(201);

    await post('/api/v1/notifications', {
      type: 'SLA_BREACH',
      title: 'TK-00001 SLA breached',
      entityType: 'Ticket',
    }).expect(201);

    await post('/api/v1/notifications', {
      type: 'INSIGHT',
      title: 'Revenue trending down',
      body: 'MRR dropped 12% month-over-month',
    }).expect(201);

    // List shows all 3, all unread
    const list = await get('/api/v1/notifications').expect(200);
    expect(list.body.data.rows).toHaveLength(3);
    expect(list.body.data.unread).toBe(3);

    // Mark first as read
    const firstId = list.body.data.rows[0].id as string;
    await patch(`/api/v1/notifications/${firstId}/read`).expect(200);

    const afterRead = await get('/api/v1/notifications').expect(200);
    expect(afterRead.body.data.unread).toBe(2);

    // Mark all read
    await patch('/api/v1/notifications/read-all').expect(200);
    const allRead = await get('/api/v1/notifications').expect(200);
    expect(allRead.body.data.unread).toBe(0);

    // Idempotent: marking already-read doesn't error
    await patch(`/api/v1/notifications/${firstId}/read`).expect(200);

    // Delete one
    const secondId = list.body.data.rows[1].id as string;
    await del(`/api/v1/notifications/${secondId}`).expect(200);
    const afterDelete = await get('/api/v1/notifications').expect(200);
    expect(afterDelete.body.data.rows).toHaveLength(2);

    // 404 for non-existent
    await patch('/api/v1/notifications/does-not-exist/read').expect(404);
    await del('/api/v1/notifications/does-not-exist').expect(404);

    // Validation: missing required fields
    await post('/api/v1/notifications', {}).expect(400);
  });
});
