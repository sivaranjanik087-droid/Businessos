import { Module, type Provider } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService, TENANT_DB } from '../prisma/prisma.service';

const tenantProvider: Provider = {
  provide: TENANT_DB,
  useFactory: (prisma: PrismaService) => prisma.tenant,
  inject: [PrismaService],
};

@Module({
  imports: [PrismaModule],
  providers: [tenantProvider],
  exports: [tenantProvider],
})
export class TenancyModule {}
