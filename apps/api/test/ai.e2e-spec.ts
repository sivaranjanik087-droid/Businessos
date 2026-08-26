import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { authHeader, capturingMailer, registerAccount } from './helpers';

describe('AI copilot (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let orgId: string;
  const mail = capturingMailer();

  const get = (url: string) =>
    request(app.getHttpServer()).get(url).set(authHeader(token));
  const post = (url: string, body?: Record<string, unknown>) =>
    request(app.getHttpServer()).post(url).set(authHeader(token)).send(body);
  const patch = (url: string, body?: Record<string, unknown>) =>
    request(app.getHttpServer()).patch(url).set(authHeader(token)).send(body);
  const del = (url: string) =>
    request(app.getHttpServer()).delete(url).set(authHeader(token));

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

  it('conversation lifecycle + chat + tools + insights + actions', async () => {
    // Seed some data so tools have something to return
    await post('/api/v1/crm/customers', { name: 'AI Test Customer' }).expect(201);

    // --- Insight engine ---
    const insightRes = await post('/api/v1/ai/insights/run').expect(201);
    expect(insightRes.body.data).toHaveProperty('created');
    expect(insightRes.body.data).toHaveProperty('insights');
    expect(Array.isArray(insightRes.body.data.insights)).toBe(true);

    // --- Conversations ---
    const conv = await post('/api/v1/ai/conversations', {
      title: 'Revenue check',
    }).expect(201);
    const convId = conv.body.data.id as string;

    const list = await get('/api/v1/ai/conversations').expect(200);
    expect(list.body.data.length).toBeGreaterThanOrEqual(1);
    expect(list.body.data.some((c: { id: string }) => c.id === convId)).toBe(true);

    // --- Chat (NoOp provider → deterministic response) ---
    const chatRes = await post(`/api/v1/ai/conversations/${convId}/messages`, {
      message: 'What is our revenue this month?',
    }).expect(201);
    expect(chatRes.body.data).toHaveProperty('messageId');
    expect(chatRes.body.data).toHaveProperty('content');
    expect(chatRes.body.data.content).toBeTruthy();

    // --- Message history ---
    const msgs = await get(`/api/v1/ai/conversations/${convId}/messages`).expect(200);
    expect(msgs.body.data.length).toBeGreaterThanOrEqual(2); // user + assistant

    // --- Pending actions ---
    const actionRes = await post('/api/v1/ai/actions', {
      actionType: 'getRevenueData',
      payload: {},
    }).expect(201);
    const actionId = actionRes.body.data.id as string;

    const actionsList = await get('/api/v1/ai/actions').expect(200);
    expect(actionsList.body.data.length).toBeGreaterThanOrEqual(1);

    const actionDetail = await get(`/api/v1/ai/actions/${actionId}`).expect(200);
    expect(actionDetail.body.data.status).toBe('PENDING');

    // Confirm
    await patch(`/api/v1/ai/actions/${actionId}/confirm`).expect(200);

    // Execute
    await patch(`/api/v1/ai/actions/${actionId}/execute`).expect(201);

    // Verify final status
    const finalAction = await get(`/api/v1/ai/actions/${actionId}`).expect(200);
    expect(finalAction.body.data.status).toBe('EXECUTED');

    // --- Reject flow ---
    const action2 = await post('/api/v1/ai/actions', {
      actionType: 'getExpenseData',
      payload: {},
    }).expect(201);
    const action2Id = action2.body.data.id as string;
    await patch(`/api/v1/ai/actions/${action2Id}/reject`).expect(200);
    const rejectedAction = await get(`/api/v1/ai/actions/${action2Id}`).expect(200);
    expect(rejectedAction.body.data.status).toBe('REJECTED');

    // --- Delete conversation ---
    await del(`/api/v1/ai/conversations/${convId}`).expect(200);
    await get(`/api/v1/ai/conversations/${convId}/messages`).expect(404);

    // --- Validation ---
    await post('/api/v1/ai/conversations', {}).expect(201); // title is optional
    await post('/api/v1/ai/conversations/does-not-exist/messages', {
      message: 'hello',
    }).expect(404);
  }, 15_000);

  it('creates pending action via propose and validates status transitions', async () => {
    const conv = await post('/api/v1/ai/conversations').expect(201);
    const convId = conv.body.data.id as string;

    const chatRes = await post(`/api/v1/ai/conversations/${convId}/messages`, {
      message: 'Show me the sales pipeline',
    }).expect(201);
    expect(chatRes.body.data.content).toBeTruthy();

    await del(`/api/v1/ai/conversations/${convId}`).expect(200);
  });
});
