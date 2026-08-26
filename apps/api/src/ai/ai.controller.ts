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

import { AiChatService } from './chat.service';
import { AiActionsService } from './actions.service';
import { InsightEngine } from './insights/insight-engine';
import { ChatDto, CreateConversationDto } from './dto/ai.dto';

@Controller('ai')
export class AiController {
  constructor(
    private readonly chatSvc: AiChatService,
    private readonly actions: AiActionsService,
    private readonly insights: InsightEngine,
  ) {}

  // ── Conversations ────────────────────────────────────────────────────────

  @Get('conversations')
  listConversations() {
    return this.chatSvc.listConversations();
  }

  @HttpCode(201)
  @Post('conversations')
  createConversation(@Body() dto: CreateConversationDto) {
    return this.chatSvc.createConversation(dto.title);
  }

  @Get('conversations/:id/messages')
  listMessages(@Param('id') id: string) {
    return this.chatSvc.listMessages(id);
  }

  @Post('conversations/:id/messages')
  sendMessage(@Param('id') id: string, @Body() dto: ChatDto) {
    return this.chatSvc.chat(id, dto.message);
  }

  @Delete('conversations/:id')
  deleteConversation(@Param('id') id: string) {
    return this.chatSvc.deleteConversation(id);
  }

  // ── Pending actions ──────────────────────────────────────────────────────

  @HttpCode(201)
  @Post('actions')
  proposeAction(@Body() dto: { actionType: string; payload?: Record<string, unknown> }) {
    return this.actions.propose(dto.actionType, dto.payload ?? {});
  }

  @Get('actions')
  listActions(@Query('status') status?: string) {
    return this.actions.list(status);
  }

  @Get('actions/:id')
  getAction(@Param('id') id: string) {
    return this.actions.get(id);
  }

  @Patch('actions/:id/confirm')
  confirmAction(@Param('id') id: string) {
    return this.actions.confirm(id);
  }

  @Patch('actions/:id/reject')
  rejectAction(@Param('id') id: string) {
    return this.actions.reject(id);
  }

  @HttpCode(201)
  @Patch('actions/:id/execute')
  executeAction(@Param('id') id: string) {
    return this.actions.execute(id);
  }

  // ── Insights ─────────────────────────────────────────────────────────────

  @HttpCode(201)
  @Post('insights/run')
  runInsightEngine() {
    return this.insights.run();
  }
}
