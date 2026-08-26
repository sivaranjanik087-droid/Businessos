/* eslint-disable @typescript-eslint/no-explicit-any */
import { Inject, Injectable, NotFoundException } from '@nestjs/common';

import { TENANT_DB } from '../prisma/prisma.service';
import type { TenantPrismaClient } from '../prisma/prisma.service';
import { requireTenantContext } from '../tenancy/tenant-context';
import { tenantCreateData } from '../common/prisma-input';
import type { LlmMessage, LlmProvider } from './llm/llm.provider';
import { TOOL_MAP, toOpenAITools, type ToolContext } from './tools/ai-tools';

const SYSTEM_PROMPT = `You are BusinessOS Copilot, an AI assistant for a multi-tenant business management platform.
You have access to the tenant's real business data through tool calls. Always call tools to answer questions
about revenue, expenses, customers, inventory, support tickets, or employees. Never fabricate numbers.
When a user asks for an action that modifies data (create a task, update a deal, etc.), respond with a
"proposed action" JSON block so the backend can create a PendingAiAction for human confirmation.`;

const MAX_TOOL_ROUNDS = 5;

@Injectable()
export class AiChatService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantPrismaClient,
    @Inject('LLM_PROVIDER') private readonly llm: LlmProvider,
  ) {}

  /** List conversations for the current user. */
  async listConversations() {
    const ctx = requireTenantContext();
    return this.db.aiConversation.findMany({
      where: { organizationId: ctx.organizationId, userId: ctx.userId },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      select: { id: true, title: true, createdAt: true, updatedAt: true },
    });
  }

  /** Create a new conversation. */
  async createConversation(title?: string) {
    const ctx = requireTenantContext();
    return this.db.aiConversation.create({
      data: tenantCreateData({
        userId: ctx.userId,
        title: title ?? 'New conversation',
      }),
      select: { id: true, title: true, createdAt: true },
    });
  }

  /** Send a message and get a response (with tool-call loop). */
  async chat(conversationId: string, userMessage: string) {
    const ctx = requireTenantContext();
    const conversation = await this.db.aiConversation.findFirst({
      where: { id: conversationId, organizationId: ctx.organizationId },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');

    // Persist user message
    await this.db.aiMessage.create({
      data: tenantCreateData({
        conversationId,
        role: 'USER',
        content: userMessage,
      }),
    });

    // Build message history
    const history = await this.db.aiMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
      select: { role: true, content: true, toolName: true, toolPayload: true },
    });

    const messages: LlmMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...history.map((m) => ({
        role: m.role.toLowerCase() as LlmMessage['role'],
        content: m.content,
      })),
    ];

    const toolCtx: ToolContext = {
      prisma: this.db,
      organizationId: ctx.organizationId,
      userId: ctx.userId,
    };

    const openAITools = toOpenAITools();
    let finalContent = '';
    const toolCallLogs: Array<{ name: string; result: unknown }> = [];

    // Tool-call loop
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const response = await this.llm.chat(
        conversation.title ?? 'conversation',
        messages,
        openAITools,
      );

      // No tool calls → we have a final answer
      if (!response.tool_calls?.length || response.tool_calls.length === 0) {
        finalContent = response.content ?? 'No response generated.';
        break;
      }

      // Execute each tool call
      const assistantContent = response.content ?? '';
      if (assistantContent) {
        messages.push({ role: 'assistant', content: assistantContent });
      }

      for (const tc of response.tool_calls) {
        const tool = TOOL_MAP[tc.name];
        let result: unknown;
        if (!tool) {
          result = { error: `Unknown tool: ${tc.name}` };
        } else {
          try {
            const input = JSON.parse(tc.arguments);
            result = await tool.execute(toolCtx, input);
          } catch (err: any) {
            result = { error: err.message };
          }
        }

        toolCallLogs.push({ name: tc.name, result });
        messages.push({
          role: 'tool',
          content: JSON.stringify(result),
          tool_call_id: tc.id,
        });

        // Persist tool call as assistant message
        await this.db.aiMessage.create({
          data: tenantCreateData({
            conversationId,
            role: 'TOOL',
            content: JSON.stringify(result),
            toolName: tc.name,
            toolPayload: result as any,
          }),
        });
      }
    }

    // If LLM produced no content after all rounds (e.g. NoOp provider)
    if (!finalContent) {
      finalContent = toolCallLogs.length > 0
        ? `I queried ${toolCallLogs.map((t) => t.name).join(', ')} and retrieved the data.`
        : 'I was unable to generate a response. Ensure an AI provider is configured.';
    }

    // Persist final assistant message
    const assistantMsg = await this.db.aiMessage.create({
      data: tenantCreateData({
        conversationId,
        role: 'ASSISTANT',
        content: finalContent,
      }),
    });

    // Update conversation title if it's the first exchange
    await this.db.aiConversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });

    return {
      messageId: assistantMsg.id,
      content: finalContent,
      toolCalls: toolCallLogs,
    };
  }

  /** List messages for a conversation. */
  async listMessages(conversationId: string) {
    const ctx = requireTenantContext();
    const conversation = await this.db.aiConversation.findFirst({
      where: { id: conversationId, organizationId: ctx.organizationId },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');

    return this.db.aiMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        role: true,
        content: true,
        toolName: true,
        createdAt: true,
      },
    });
  }

  /** Delete a conversation and all its messages. */
  async deleteConversation(conversationId: string) {
    const ctx = requireTenantContext();
    const conversation = await this.db.aiConversation.findFirst({
      where: { id: conversationId, organizationId: ctx.organizationId },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');
    await this.db.aiMessage.deleteMany({ where: { conversationId } });
    await this.db.aiConversation.delete({ where: { id: conversationId } });
  }
}
