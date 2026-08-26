import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { authHeader, capturingMailer, registerAccount } from './helpers';

describe('HR workflows (e2e)', () => {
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

  it('department → employee → headcount', async () => {
    const dept = await post('/api/v1/hr/departments', { name: 'Engineering' }).expect(201);
    const deptId = dept.body.data.id as string;

    // Duplicate department name rejected
    await post('/api/v1/hr/departments', { name: 'Engineering' }).expect(409);

    const employee = await post('/api/v1/hr/employees', {
      firstName: 'Rohit',
      lastName: 'Verma',
      email: 'rohit.verma@acme.test',
      departmentId: deptId,
      jobTitle: 'Senior Engineer',
      salary: 1800000,
    }).expect(201);
    expect(employee.body.data.status).toBe('ACTIVE');

    // Delete blocked while staffed
    await request(app.getHttpServer())
      .delete(`/api/v1/hr/departments/${deptId}`)
      .set(authHeader(token))
      .expect(409);

    const headcount = await get('/api/v1/hr/headcount').expect(200);
    expect(headcount.body.data.byStatus[0].count).toBeGreaterThanOrEqual(1);
    expect(headcount.body.data.byDepartment[0].count).toBe(1);
  });

  it('hiring pipeline: opening → candidate → apply → stages → hired', async () => {
    const opening = await post('/api/v1/hr/job-openings', {
      title: 'Backend Engineer II',
      description:
        'Build NestJS services powering the BusinessOS platform. 3+ years experience required.',
    }).expect(201);
    const openingId = opening.body.data.id as string;

    const candidate = await post('/api/v1/hr/candidates', {
      firstName: 'Ananya',
      lastName: 'Iyer',
      email: 'ananya.iyer@test.in',
      source: 'LinkedIn',
    }).expect(201);
    const candidateId = candidate.body.data.id as string;

    const application = await post('/api/v1/hr/applications', {
      candidateId,
      jobOpeningId: openingId,
    }).expect(201);
    const applicationId = application.body.data.id as string;
    expect(application.body.data.stage).toBe('APPLIED');

    // Duplicate application refused
    await post('/api/v1/hr/applications', {
      candidateId,
      jobOpeningId: openingId,
    }).expect(409);

    for (const stage of ['SCREENING', 'INTERVIEW', 'OFFER']) {
      await request(app.getHttpServer())
        .patch(`/api/v1/hr/applications/${applicationId}/stage`)
        .set(authHeader(token))
        .send({ stage, rating: stage === 'INTERVIEW' ? 4 : undefined })
        .expect(200);
    }

    const hired = await request(app.getHttpServer())
      .patch(`/api/v1/hr/applications/${applicationId}/stage`)
      .set(authHeader(token))
      .send({ stage: 'HIRED' })
      .expect(200);
    expect(hired.body.data.stage).toBe('HIRED');
    expect(hired.body.data.decidedAt).toBeTruthy();

    // Closing the opening stamps closedAt
    const closed = await request(app.getHttpServer())
      .patch(`/api/v1/hr/job-openings/${openingId}`)
      .set(authHeader(token))
      .send({ status: 'CLOSED' })
      .expect(200);
    expect(closed.body.data.closedAt).toBeTruthy();

    // Applications to a closed opening are refused
    const second = await post('/api/v1/hr/candidates', {
      firstName: 'Vikram',
      lastName: 'Rao',
      email: 'vikram.rao@test.in',
    }).expect(201);
    await post('/api/v1/hr/applications', {
      candidateId: second.body.data.id,
      jobOpeningId: openingId,
    }).expect(409);
  });
});
