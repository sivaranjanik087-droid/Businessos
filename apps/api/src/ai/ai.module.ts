import { Module } from '@nestjs/common';

import { AiController } from './ai.controller';
import { AiChatService } from './chat.service';
import { AiActionsService } from './actions.service';
import { InsightEngine } from './insights/insight-engine';
import { TenancyModule } from '../tenancy/tenant.module';
import { AuditModule } from '../common/audit/audit.module';
import { LLM_PROVIDER_TOKEN, OpenAiCompatibleProvider } from './llm/openai.provider';
import { NoOpLlmProvider } from './llm/llm.provider';

const llmProvider = {
  provide: LLM_PROVIDER_TOKEN,
  useFactory: () => {
    const provider = process.env.AI_PROVIDER || 'none';
    if (provider === 'openai-compatible' || provider === 'ollama') {
      return new OpenAiCompatibleProvider();
    }
    return new NoOpLlmProvider();
  },
};

@Module({
  imports: [TenancyModule, AuditModule],
  controllers: [AiController],
  providers: [AiChatService, AiActionsService, InsightEngine, llmProvider],
})
export class AiModule {}
