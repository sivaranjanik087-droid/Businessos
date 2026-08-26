export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_call_id?: string;
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface LlmCompletionResponse {
  content: string | null;
  tool_calls: LlmToolCall[];
}

export interface LlmProvider {
  chat(
    model: string,
    messages: LlmMessage[],
    tools?: unknown[],
  ): Promise<LlmCompletionResponse>;
}

/** When no LLM is configured, the copilot operates in deterministic-only mode. */
export class NoOpLlmProvider implements LlmProvider {
  async chat(
    _model: string,
    _messages: LlmMessage[],
    _tools?: unknown[],
  ): Promise<LlmCompletionResponse> {
    return { content: null, tool_calls: [] };
  }
}
