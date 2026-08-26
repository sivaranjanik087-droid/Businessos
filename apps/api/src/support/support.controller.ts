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

import { CreateTicketCommentDto, CreateTicketDto, UpdateTicketDto } from './dto/support.dto';
import { SupportService } from './support.service';

@Controller('support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get('queue-stats')
  queueStats() {
    return this.support.queueStats();
  }

  @Get('tickets')
  listTickets(@Query() query: Record<string, unknown>) {
    return this.support.listTickets(query);
  }

  @HttpCode(201)
  @Post('tickets')
  createTicket(@Body() dto: CreateTicketDto) {
    return this.support.createTicket(dto);
  }

  @Get('tickets/:id')
  getTicket(@Param('id') id: string) {
    return this.support.getTicket(id);
  }

  @Patch('tickets/:id')
  updateTicket(@Param('id') id: string, @Body() dto: UpdateTicketDto) {
    return this.support.updateTicket(id, dto);
  }

  @HttpCode(201)
  @Post('tickets/:id/comments')
  addComment(@Param('id') id: string, @Body() dto: CreateTicketCommentDto) {
    return this.support.addComment(id, dto);
  }
}
