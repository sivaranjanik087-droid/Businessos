import {
  type MiddlewareConsumer,
  Module,
  type NestModule,
  type Provider,
  type Type,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD, APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import type { Env } from './env/validate-env';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { RolesGuard } from './auth/guards/roles.guard';
import { TenantContextMiddleware } from './auth/tenant-context.middleware';
import { MailerModule } from './common/mailer/mailer.module';
import { AuditModule } from './common/audit/audit.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { CrmModule } from './crm/crm.module';
import { FinanceModule } from './finance/finance.module';
import { InventoryModule } from './inventory/inventory.module';
import { HrModule } from './hr/hr.module';
import { SupportModule } from './support/support.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AiModule } from './ai/ai.module';
import { SearchModule } from './search/search.module';
import { validateEnv } from './env/validate-env';

// Registered here (not in main.ts) so that every entry point — the HTTP
// server, e2e tests, future cron/consumer contexts — shares the same
// response envelope and error handling.
const globalProviders: Array<Type<unknown> | Provider> = [
  // Order matters: rate-limit → authenticate → authorize.
  { provide: APP_GUARD, useClass: ThrottlerGuard },
  { provide: APP_GUARD, useClass: JwtAuthGuard },
  { provide: APP_GUARD, useClass: RolesGuard },
  {
    provide: APP_PIPE,
    useValue: new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  },
  { provide: APP_FILTER, useClass: AllExceptionsFilter },
  { provide: APP_INTERCEPTOR, useClass: TransformInterceptor },
];

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv,
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        throttlers: [
          {
            ttl: config.get('THROTTLE_TTL_SECONDS', { infer: true }) * 1000,
            limit: config.get('THROTTLE_LIMIT', { infer: true }),
          },
        ],
      }),
    }),
    PrismaModule,
    MailerModule,
    AuditModule,
    HealthModule,
    AuthModule,
    OrganizationsModule,
    CrmModule,
    FinanceModule,
    InventoryModule,
    HrModule,
    SupportModule,
    AnalyticsModule,
    NotificationsModule,
    AiModule,
    SearchModule,
  ],
  providers: globalProviders,
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Wraps every route (including @Public ones) so services always resolve
    // a tenant context when a valid Bearer token is present.
    consumer.apply(TenantContextMiddleware).forRoutes('*');
  }
}
