import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { Roles } from '../auth/decorators/roles.decorator';
import type { OrgRole } from '@prisma/client';
import {
  CreateProductDto,
  CreatePurchaseOrderDto,
  CreateStockMovementDto,
  CreateSupplierDto,
  CreateWarehouseDto,
  ReceivePurchaseOrderDto,
  UpdatePoStatusDto,
  UpdateProductDto,
  UpdateSupplierDto,
} from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

const OPS: Array<OrgRole> = ['OWNER', 'ADMIN', 'OPERATIONS_MANAGER'];

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inv: InventoryService) {}

  // --- Suppliers -------------------------------------------------------------

  @Get('suppliers')
  listSuppliers(@Query() query: Record<string, unknown>) {
    return this.inv.listSuppliers(query);
  }

  @Roles(...OPS)
  @HttpCode(201)
  @Post('suppliers')
  createSupplier(@Body() dto: CreateSupplierDto) {
    return this.inv.createSupplier(dto);
  }

  @Roles(...OPS)
  @Patch('suppliers/:id')
  updateSupplier(@Param('id') id: string, @Body() dto: UpdateSupplierDto) {
    return this.inv.updateSupplier(id, dto);
  }

  // --- Products / Warehouses ---------------------------------------------------

  @Get('products')
  listProducts(@Query() query: Record<string, unknown>) {
    return this.inv.listProducts(query);
  }

  @Roles(...OPS)
  @HttpCode(201)
  @Post('products')
  createProduct(@Body() dto: CreateProductDto) {
    return this.inv.createProduct(dto);
  }

  @Roles(...OPS)
  @Patch('products/:id')
  updateProduct(@Param('id') id: string, @Body() dto: UpdateProductDto) {
    return this.inv.updateProduct(id, dto);
  }

  @Get('warehouses')
  listWarehouses() {
    return this.inv.listWarehouses();
  }

  @Roles(...OPS)
  @HttpCode(201)
  @Post('warehouses')
  createWarehouse(@Body() dto: CreateWarehouseDto) {
    return this.inv.createWarehouse(dto);
  }

  // --- Stock --------------------------------------------------------------------

  @Get('stock/movements')
  listMovements(@Query() query: Record<string, unknown>) {
    return this.inv.listMovements(query);
  }

  @Roles(...OPS)
  @HttpCode(201)
  @Post('stock/movements')
  createMovement(@Body() dto: CreateStockMovementDto) {
    return this.inv.createMovement(dto);
  }

  @Roles(...OPS)
  @Get('stock/low')
  lowStock() {
    return this.inv.lowStock();
  }

  // --- Purchase orders --------------------------------------------------------------

  @Get('purchase-orders')
  listPurchaseOrders(@Query() query: Record<string, unknown>) {
    return this.inv.listPurchaseOrders(query);
  }

  @Roles(...OPS)
  @HttpCode(201)
  @Post('purchase-orders')
  createPurchaseOrder(@Body() dto: CreatePurchaseOrderDto) {
    return this.inv.createPurchaseOrder(dto);
  }

  @Roles(...OPS)
  @HttpCode(200)
  @Post('purchase-orders/:id/receive')
  receive(@Param('id') id: string, @Body() dto: ReceivePurchaseOrderDto) {
    return this.inv.receivePurchaseOrder(id, dto);
  }

  @Roles(...OPS)
  @Patch('purchase-orders/:id/status')
  updateStatus(@Param('id') id: string, @Body() _dto: UpdatePoStatusDto) {
    void _dto;
    return this.inv.cancelPurchaseOrder(id);
  }
}
