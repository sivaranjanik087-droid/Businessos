import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@businessos/types';
import { Public } from '../auth/decorators/public.decorator';
import { HealthService } from './health.service';

// Keep in sync with package.json version.
const APP_VERSION = '0.1.0';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Public()
  @Get()
  async check(): Promise<HealthResponse> {
    const database = await this.healthService.checkDatabase();
    const nodeEnv = (process.env.NODE_ENV ?? 'development') as
      | 'development'
      | 'test'
      | 'production';

    return {
      status: database.connected ? 'ok' : 'degraded',
      service: 'businessos-api',
      version: APP_VERSION,
      environment: nodeEnv,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database,
    };
  }
}
