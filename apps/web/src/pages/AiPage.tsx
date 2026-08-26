import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';

import { apiGet, apiPost } from '../lib/api-client';

interface Conversation {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

interface Message {
  id: string;
  role: string;
  content: string;
  toolName: string | null;
  createdAt: string;
}

export function AiPage() {
  const qc = useQueryClient();
  const [activeConv, setActiveConv] = useState<string | null>(null);
  const [input, setInput] = useState('');

  const conversations = useQuery({
    queryKey: ['ai', 'conversations'],
    queryFn: ({ signal }) => apiGet<Conversation[]>('/ai/conversations', signal),
  });

  const messages = useQuery({
    queryKey: ['ai', 'messages', activeConv],
    queryFn: ({ signal }) => apiGet<Message[]>(`/ai/conversations/${activeConv}/messages`, signal),
    enabled: !!activeConv,
  });

  const createConv = useMutation({
    mutationFn: () => apiPost<Conversation>('/ai/conversations', {}),
    onSuccess: (conv) => {
      qc.invalidateQueries({ queryKey: ['ai', 'conversations'] });
      setActiveConv(conv.id);
    },
  });

  const sendMessage = useMutation({
    mutationFn: (message: string) =>
      apiPost<{ content: string }>(`/ai/conversations/${activeConv}/messages`, { message }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ai', 'messages', activeConv] });
      setInput('');
    },
  });

  const handleSend = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !activeConv) return;
    sendMessage.mutate(input.trim());
  };

  return (
    <div className="flex h-full gap-4">
      <div className="w-56 shrink-0 space-y-2">
        <button
          onClick={() => createConv.mutate()}
          disabled={createConv.isPending}
          className="w-full rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-400"
        >
          + New chat
        </button>
        <div className="space-y-1">
          {conversations.data?.map((c) => (
            <button
              key={c.id}
              onClick={() => setActiveConv(c.id)}
              className={`w-full truncate rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                activeConv === c.id
                  ? 'bg-emerald-500/10 text-emerald-400'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {c.title ?? 'New chat'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col rounded-xl border border-slate-800 bg-slate-900/40">
        {!activeConv ? (
          <div className="flex flex-1 items-center justify-center">
            <div className="text-center">
              <p className="text-lg font-medium text-slate-300">AI Copilot</p>
              <p className="mt-1 text-sm text-slate-500">
                Start a new conversation to query your business data.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 space-y-3 overflow-auto p-4">
              {messages.data?.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'USER' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[70%] rounded-lg px-3 py-2 text-sm ${
                      m.role === 'USER'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-800 text-slate-200'
                    }`}
                  >
                    {m.content}
                    {m.toolName && (
                      <span className="mt-1 block text-xs text-slate-400">
                        via {m.toolName}
                      </span>
                    )}
                  </div>
                </div>
              ))}
              {sendMessage.isPending && (
                <div className="flex justify-start">
                  <div className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-400 animate-pulse">
                    Thinking…
                  </div>
                </div>
              )}
            </div>

            <form onSubmit={handleSend} className="border-t border-slate-800 p-3">
              <div className="flex gap-2">
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask about your business…"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500"
                  disabled={sendMessage.isPending}
                />
                <button
                  type="submit"
                  disabled={sendMessage.isPending || !input.trim()}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
