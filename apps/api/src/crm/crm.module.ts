import { Module } from '@nestjs/common';

import { CrmController } from './crm.controller';
import { CrmService } from './crm.service';
import { TenancyModule } from '../tenancy/tenant.module';

@Module({
  imports: [TenancyModule],
  controllers: [CrmController],
  providers: [CrmService],
})
export class CrmModule {}
