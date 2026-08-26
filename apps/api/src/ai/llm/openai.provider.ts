import { Injectable, Logger } from '@nestjs/common';
import type { LlmCompletionResponse, LlmMessage, LlmProvider } from './llm.provider';
import { NoOpLlmProvider } from './llm.provider';

const log = new Logger('OpenAiProvider');

/**
 * OpenAI-compatible adapter (works with OpenAI, Together, Groq, vLLM, etc.).
 * Reads AI_BASE_URL, AI_MODEL, AI_API_KEY from process.env.
 */
@Injectable()
export class OpenAiCompatibleProvider implements LlmProvider {
  private baseUrl: string;
  private model: string;
  private apiKey: string;

  constructor() {
    this.baseUrl = process.env.AI_BASE_URL || 'https://api.openai.com/v1';
    this.model = process.env.AI_MODEL || 'gpt-4o-mini';
    this.apiKey = process.env.AI_API_KEY || '';
  }

  async chat(
    _model: string,
    messages: LlmMessage[],
    tools?: unknown[],
  ): Promise<LlmCompletionResponse> {
    if (!this.apiKey) {
      log.warn('AI_API_KEY not set — falling back to NoOp');
      return new NoOpLlmProvider().chat(_model, messages, tools);
    }

    const body: Record<string, unknown> = {
      model: this.model,
      messages,
      temperature: 0.2,
    };
    if (tools?.length) body.tools = tools;

    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`LLM request failed (${res.status}): ${text.slice(0, 300)}`);
    }

    const json = (await res.json()) as {
      choices: Array<{ message: { content: string | null; tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }> } }>;
    };
    const msg = json.choices?.[0]?.message;
    return {
      content: msg?.content ?? null,
      tool_calls:
        msg?.tool_calls?.map((tc) => ({
          id: tc.id,
          name: tc.function.name,
          arguments: tc.function.arguments,
        })) ?? [],
    };
  }
}

export const LLM_PROVIDER_TOKEN = 'LLM_PROVIDER';
