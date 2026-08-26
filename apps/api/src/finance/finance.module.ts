import { Module } from '@nestjs/common';

import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { TenancyModule } from '../tenancy/tenant.module';

@Module({
  imports: [TenancyModule],
  controllers: [FinanceController],
  providers: [FinanceService],
})
export class FinanceModule {}
