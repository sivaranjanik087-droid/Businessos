import {
  Body,
  Controller,
  Delete,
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
  CreateCategoryDto,
  CreateExpenseDto,
  CreateInvoiceDto,
  CreatePaymentDto,
  UpdateExpenseDto,
  UpdateInvoiceStatusDto,
} from './dto/finance.dto';
import { FinanceService } from './finance.service';

const FINANCE: Array<OrgRole> = ['OWNER', 'ADMIN', 'FINANCE_MANAGER'];

@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  // --- Categories -----------------------------------------------------------

  @Get('categories')
  listCategories(@Query('kind') kind?: string) {
    return this.finance.listCategories(kind);
  }

  @Roles(...FINANCE)
  @HttpCode(201)
  @Post('categories')
  createCategory(@Body() dto: CreateCategoryDto) {
    return this.finance.createCategory(dto);
  }

  @Roles(...FINANCE)
  @Delete('categories/:id')
  deleteCategory(@Param('id') id: string) {
    return this.finance.deleteCategory(id);
  }

  // --- Invoices --------------------------------------------------------------

  @Roles(...FINANCE)
  @Get('invoices')
  listInvoices(@Query() query: Record<string, unknown>) {
    return this.finance.listInvoices(query);
  }

  @Roles(...FINANCE)
  @HttpCode(201)
  @Post('invoices')
  createInvoice(@Body() dto: CreateInvoiceDto) {
    return this.finance.createInvoice(dto);
  }

  @Roles(...FINANCE)
  @Get('invoices/:id')
  getInvoice(@Param('id') id: string) {
    return this.finance.getInvoice(id);
  }

  @Roles(...FINANCE)
  @Patch('invoices/:id/status')
  markInvoiceStatus(
    @Param('id') id: string,
    @Body() dto: UpdateInvoiceStatusDto,
  ) {
    return this.finance.markInvoiceStatus(id, dto.status);
  }

  @Roles(...FINANCE)
  @Delete('invoices/:id')
  deleteInvoice(@Param('id') id: string) {
    return this.finance.deleteInvoice(id);
  }

  // --- Payments ----------------------------------------------------------------

  @Roles(...FINANCE)
  @HttpCode(201)
  @Post('payments')
  createPayment(@Body() dto: CreatePaymentDto) {
    return this.finance.createPayment(dto);
  }

  @Roles(...FINANCE)
  @Get('receivables')
  accountsReceivable() {
    return this.finance.accountsReceivable();
  }

  // --- Expenses -----------------------------------------------------------------

  @Roles(...FINANCE)
  @Get('expenses')
  listExpenses(@Query() query: Record<string, unknown>) {
    return this.finance.listExpenses(query);
  }

  @Roles(...FINANCE)
  @HttpCode(201)
  @Post('expenses')
  createExpense(@Body() dto: CreateExpenseDto) {
    return this.finance.createExpense(dto);
  }

  @Roles(...FINANCE)
  @Patch('expenses/:id')
  updateExpense(@Param('id') id: string, @Body() dto: UpdateExpenseDto) {
    return this.finance.updateExpense(id, dto);
  }

  @Roles(...FINANCE)
  @Delete('expenses/:id')
  deleteExpense(@Param('id') id: string) {
    return this.finance.deleteExpense(id);
  }

  @Roles(...FINANCE)
  @Get('expenses/trend')
  expenseTrend() {
    return this.finance.expenseTrend();
  }
}
