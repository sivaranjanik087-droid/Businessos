import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  authHeader,
  capturingMailer,
  registerAccount,
} from './helpers';

const extractToken = (body: string): string | null =>
  /token=([a-f0-9]+)/.exec(body)?.[1] ?? null;

describe('Auth lifecycle (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const mail = capturingMailer();
  const emailsToClean: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(mail.provides.provide)
      .useValue(mail.provides.useValue)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    // Orgs cascade to members, invitations, refresh tokens' org data.
    await prisma.organization.deleteMany({
      where: { name: { contains: 'Test Org ' } },
    });
    await prisma.user.deleteMany({ where: { email: { in: emailsToClean } } });
    await app.close();
  });

  it('registers a user + organization and returns OWNER tokens', async () => {
    const session = await registerAccount(app);
    emailsToClean.push(session.email);

    expect(session.role).toBe('OWNER');
    expect(session.accessToken).toBeTruthy();
    expect(session.refreshToken).toContain('bos_rt=');
    expect(session.organizationId).toBeTruthy();

    const verificationMail = mail.sent.find((m) => m.to === session.email);
    expect(verificationMail).toBeDefined();
    expect(extractToken(verificationMail!.body)).toBeTruthy();
  });

  it('GET /auth/me returns profile without leaking secrets', async () => {
    const session = await registerAccount(app);
    emailsToClean.push(session.email);

    const response = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set(authHeader(session.accessToken))
      .expect(200);

    expect(response.body.data).toMatchObject({
      email: session.email,
      role: 'OWNER',
      organization: expect.objectContaining({ id: session.organizationId }),
    });
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
    expect(JSON.stringify(response.body)).not.toContain('TokenHash');
  });

  it('rejects anonymous access to protected routes', async () => {
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
  });

  it('refresh rotates tokens; reuse of the rotated token kills the session', async () => {
    const session = await registerAccount(app);
    emailsToClean.push(session.email);
    const cookie = session.refreshToken!;

    const first = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie)
      .expect(200);
    const rotatedCookie = (first.headers['set-cookie'] as unknown as string[])[0]!;
    expect(rotatedCookie).not.toBe(cookie);

    // Replaying the OLD cookie must trigger reuse detection…
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie)
      .expect(401);

    // …and revoke the rotated token too.
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', rotatedCookie)
      .expect(401);
  });

  it('logout revokes the refresh session', async () => {
    const session = await registerAccount(app);
    emailsToClean.push(session.email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', session.refreshToken!)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', session.refreshToken!)
      .expect(401);
  });

  it('login rejects wrong credentials without revealing which part failed', async () => {
    const session = await registerAccount(app);
    emailsToClean.push(session.email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: session.email, password: 'WrongPassword1' })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ghost@test.local', password: 'Whatever123' })
      .expect(401);
  });

  describe('invitations across organizations', () => {
    it('employee accepts invite, switches org; stranger is rejected', async () => {
      const owner = await registerAccount(app);
      const employee = await registerAccount(app, {
        organizationName: 'Employee Side Biz',
      });
      const stranger = await registerAccount(app);
      emailsToClean.push(owner.email, employee.email, stranger.email);

      // Owner invites the employee's email as EMPLOYEE.
      await request(app.getHttpServer())
        .post('/api/v1/organizations/invitations')
        .set(authHeader(owner.accessToken))
        .send({ email: employee.email, role: 'EMPLOYEE' })
        .expect(201);

      // The verification mail and the invite mail share the same recipient —
      // pick the invitation by its subject.
      const inviteMail = mail.sent.find(
        (m) => m.to === employee.email && /invited/i.test(m.subject),
      )!;
      const token = extractToken(inviteMail.body);
      expect(token).toBeTruthy();

      // A stranger with a different email cannot consume the invitation.
      await request(app.getHttpServer())
        .post('/api/v1/organizations/invitations/accept')
        .set(authHeader(stranger.accessToken))
        .send({ token })
        .expect(403);

      // The rightful recipient accepts.
      const accepted = await request(app.getHttpServer())
        .post('/api/v1/organizations/invitations/accept')
        .set(authHeader(employee.accessToken))
        .send({ token })
        .expect(200);
      expect(accepted.body.data).toMatchObject({
        organizationId: owner.organizationId,
        role: 'EMPLOYEE',
      });

      // Employee can now switch into the owner's org.
      const switched = await request(app.getHttpServer())
        .post('/api/v1/auth/switch-organization')
        .set(authHeader(employee.accessToken))
        .send({ organizationId: owner.organizationId })
        .expect(200);
      const newToken = switched.body.data.accessToken as string;

      const me = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set(authHeader(newToken))
        .expect(200);
      expect(me.body.data.organization.id).toBe(owner.organizationId);

      // EMPLOYEE role is not allowed to list members.
      await request(app.getHttpServer())
        .get('/api/v1/organizations/members')
        .set(authHeader(newToken))
        .expect(403);
    });
  });

  describe('Organization settings', () => {
    it('OWNER can update name and currency', async () => {
      const owner = await registerAccount(app);

      const updated = await request(app.getHttpServer())
        .patch('/api/v1/organizations/me')
        .set(authHeader(owner.accessToken))
        .send({ name: 'Acme Corp', currency: 'USD' })
        .expect(200);
      expect(updated.body.data.name).toBe('Acme Corp');
      expect(updated.body.data.currency).toBe('USD');

      // Read back
      const me = await request(app.getHttpServer())
        .get('/api/v1/organizations/me')
        .set(authHeader(owner.accessToken))
        .expect(200);
      expect(me.body.data.name).toBe('Acme Corp');
      expect(me.body.data.currency).toBe('USD');
    });
  });
});
