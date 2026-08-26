import { Module } from '@nestjs/common';

import { HrController } from './hr.controller';
import { HrService } from './hr.service';
import { TenancyModule } from '../tenancy/tenant.module';

@Module({
  imports: [TenancyModule],
  controllers: [HrController],
  providers: [HrService],
})
export class HrModule {}
