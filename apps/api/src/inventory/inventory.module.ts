import { Module } from '@nestjs/common';

import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { TenancyModule } from '../tenancy/tenant.module';

@Module({
  imports: [TenancyModule],
  controllers: [InventoryController],
  providers: [InventoryService],
})
export class InventoryModule {}
