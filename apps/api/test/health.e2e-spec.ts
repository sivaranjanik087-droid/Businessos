import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';

/**
 * Smoke contract for GET /api/v1/health.
 *
 * The shape assertions always run. The database-connectivity assertion only
 * runs when TEST_REQUIRE_DB=true (used in CI where Postgres is guaranteed);
 * locally, a missing database must not mask the HTTP-layer verification.
 */
describe('Health (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health returns the documented envelope', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    expect(response.body).toMatchObject({
      data: {
        status: expect.stringMatching(/^(ok|degraded)$/),
        service: 'businessos-api',
        version: expect.any(String),
        environment: expect.any(String),
        uptimeSeconds: expect.any(Number),
        timestamp: expect.any(String),
        database: expect.objectContaining({ connected: expect.any(Boolean) }),
      },
    });
  });

  (process.env.TEST_REQUIRE_DB === 'true' ? it : it.skip)(
    'reports a connected database when one is required',
    async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/health')
        .expect(200);

      expect(response.body.data.status).toBe('ok');
      expect(response.body.data.database.connected).toBe(true);
    },
  );
});
