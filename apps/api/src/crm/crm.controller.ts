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
  CreateActivityDto,
  CreateContactDto,
  CreateCustomerDto,
  CreateDealDto,
  CreateLeadDto,
  CreateNoteDto,
  CreateTaskDto,
  ConvertLeadDto,
  UpdateContactDto,
  UpdateCustomerDto,
  UpdateDealDto,
  UpdateLeadDto,
  UpdateTaskDto,
} from './dto/crm.dto';
import { CrmService } from './crm.service';

const SALES: Array<OrgRole> = [
  'OWNER',
  'ADMIN',
  'SALES_MANAGER',
  'SALES_REP',
];

@Controller('crm')
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  // --- Customers -----------------------------------------------------------

  @Get('customers')
  listCustomers(@Query() query: Record<string, unknown>) {
    return this.crm.listCustomers(query);
  }

  @Roles(...SALES)
  @HttpCode(201)
  @Post('customers')
  createCustomer(@Body() dto: CreateCustomerDto) {
    return this.crm.createCustomer(dto);
  }

  @Get('customers/:id')
  getCustomer(@Param('id') id: string) {
    return this.crm.getCustomer(id);
  }

  @Roles(...SALES)
  @Patch('customers/:id')
  updateCustomer(@Param('id') id: string, @Body() dto: UpdateCustomerDto) {
    return this.crm.updateCustomer(id, dto);
  }

  @Roles('OWNER', 'ADMIN', 'SALES_MANAGER')
  @Delete('customers/:id')
  deleteCustomer(@Param('id') id: string) {
    return this.crm.deleteCustomer(id);
  }

  // --- Contacts ------------------------------------------------------------

  @Get('contacts')
  listContacts(@Query('customerId') customerId?: string) {
    return this.crm.listContacts(customerId);
  }

  @Roles(...SALES)
  @HttpCode(201)
  @Post('customers/:customerId/contacts')
  createContact(
    @Param('customerId') customerId: string,
    @Body() dto: CreateContactDto,
  ) {
    return this.crm.createContact(customerId, dto);
  }

  @Roles(...SALES)
  @Patch('contacts/:id')
  updateContact(@Param('id') id: string, @Body() dto: UpdateContactDto) {
    return this.crm.updateContact(id, dto);
  }

  @Roles(...SALES)
  @Delete('contacts/:id')
  deleteContact(@Param('id') id: string) {
    return this.crm.deleteContact(id);
  }

  // --- Leads ---------------------------------------------------------------

  @Get('leads')
  listLeads(@Query() query: Record<string, unknown>) {
    return this.crm.listLeads(query);
  }

  @Roles(...SALES)
  @HttpCode(201)
  @Post('leads')
  createLead(@Body() dto: CreateLeadDto) {
    return this.crm.createLead(dto);
  }

  @Roles(...SALES)
  @Patch('leads/:id')
  updateLead(@Param('id') id: string, @Body() dto: UpdateLeadDto) {
    return this.crm.updateLead(id, dto);
  }

  @Roles(...SALES)
  @HttpCode(200)
  @Post('leads/:id/convert')
  convertLead(@Param('id') id: string, @Body() dto: ConvertLeadDto) {
    return this.crm.convertLead(id, dto);
  }

  @Roles('OWNER', 'ADMIN', 'SALES_MANAGER')
  @Delete('leads/:id')
  deleteLead(@Param('id') id: string) {
    return this.crm.deleteLead(id);
  }

  // --- Deals ---------------------------------------------------------------

  @Get('deals/pipeline')
  pipeline() {
    return this.crm.pipeline();
  }

  @Get('deals')
  listDeals(@Query() query: Record<string, unknown>) {
    return this.crm.listDeals(query);
  }

  @Roles(...SALES)
  @HttpCode(201)
  @Post('deals')
  createDeal(@Body() dto: CreateDealDto) {
    return this.crm.createDeal(dto);
  }

  @Roles(...SALES)
  @Patch('deals/:id')
  updateDeal(@Param('id') id: string, @Body() dto: UpdateDealDto) {
    return this.crm.updateDeal(id, dto);
  }

  @Roles('OWNER', 'ADMIN', 'SALES_MANAGER')
  @Delete('deals/:id')
  deleteDeal(@Param('id') id: string) {
    return this.crm.deleteDeal(id);
  }

  // --- Activities ----------------------------------------------------------

  @Get('activities')
  listActivities(@Query() query: Record<string, unknown>) {
    return this.crm.listActivities(query);
  }

  @HttpCode(201)
  @Post('activities')
  createActivity(@Body() dto: CreateActivityDto) {
    return this.crm.createActivity(dto);
  }

  // --- Tasks ---------------------------------------------------------------

  @Get('tasks')
  listTasks(@Query() query: Record<string, unknown>) {
    return this.crm.listTasks(query);
  }

  @HttpCode(201)
  @Post('tasks')
  createTask(@Body() dto: CreateTaskDto) {
    return this.crm.createTask(dto);
  }

  @Patch('tasks/:id')
  updateTask(@Param('id') id: string, @Body() dto: UpdateTaskDto) {
    return this.crm.updateTask(id, dto);
  }

  @Delete('tasks/:id')
  deleteTask(@Param('id') id: string) {
    return this.crm.deleteTask(id);
  }

  // --- Notes ---------------------------------------------------------------

  @Get('notes')
  listNotes(@Query() query: Record<string, unknown>) {
    return this.crm.listNotes(query);
  }

  @HttpCode(201)
  @Post('notes')
  createNote(@Body() dto: CreateNoteDto) {
    return this.crm.createNote(dto);
  }
}
