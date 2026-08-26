import { randomUUID } from 'crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { MAILER } from '../src/common/mailer/mailer.module';

export interface CapturedMail {
  to: string;
  subject: string;
  body: string;
}

/** A Mailer replacement that records every send for assertions. */
export function capturingMailer() {
  const sent: CapturedMail[] = [];
  return {
    provides: {
      provide: MAILER,
      useValue: {
        send: async (mail: CapturedMail) => {
          sent.push(mail);
        },
      },
    },
    sent,
  };
}

let counter = 0;
export function uniqueEmail(prefix = 'user'): string {
  counter += 1;
  // randomUUID guards against collisions between parallel jest workers
  // that can share the same millisecond timestamp.
  return `${prefix}-${Date.now()}-${counter}-${randomUUID().slice(0, 8)}@test.local`;
}

export interface Session {
  accessToken: string;
  refreshToken: string | null;
  organizationId: string;
  role: string;
}

const envelope = <T>(body: { data?: T }): T => body.data as T;

export async function registerAccount(
  app: INestApplication,
  overrides: Partial<{ email: string; password: string; name: string; organizationName: string }> = {},
): Promise<Session & { email: string; password: string }> {
  const credentials = {
    email: uniqueEmail(),
    password: 'Sup3rSecret!pw',
    name: 'Test Owner',
    organizationName: `Test Org ${Math.random().toString(36).slice(2, 8)}`,
    ...overrides,
  };

  const response = await request(app.getHttpServer())
    .post('/api/v1/auth/register')
    .send(credentials)
    .expect(201);

  const data = envelope<{
    accessToken: string;
    organizationId: string;
    role: string;
  }>(response.body);

  const cookie = response.headers['set-cookie']?.[0] ?? null;

  return {
    accessToken: data.accessToken,
    // supertest gives either a string or string[] depending on version
    refreshToken: typeof cookie === 'string' ? cookie : null,
    organizationId: data.organizationId,
    role: data.role,
    email: credentials.email,
    password: credentials.password,
  };
}

export function authHeader(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}
