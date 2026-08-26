import { Injectable, Logger } from '@nestjs/common';
import type { DatabaseHealth } from '@businessos/types';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Reports real database connectivity — never a hardcoded "healthy".
 * A failed ping degrades the health status instead of throwing, so
 * /health remains a reliable liveness endpoint for load balancers.
 */
@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly prisma: PrismaService) {}

  async checkDatabase(): Promise<DatabaseHealth> {
    const started = performance.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        connected: true,
        latencyMs: Math.round(performance.now() - started),
      };
    } catch (error) {
      // Full detail stays in server logs; the response only states that the
      // database is unreachable, without leaking connection details.
      this.logger.warn(
        `Database ping failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { connected: false, error: 'database unreachable' };
    }
  }
}
