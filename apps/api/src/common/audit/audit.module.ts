import { Global, Module } from '@nestjs/common';

import { PrismaModule } from '../../prisma/prisma.module';
import { TenancyModule } from '../../tenancy/tenant.module';
import { AuditService } from './audit.service';

@Global()
@Module({
  imports: [PrismaModule, TenancyModule],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
