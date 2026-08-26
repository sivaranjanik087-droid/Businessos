import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { apiGet, apiPatch } from '../lib/api-client';

interface Ticket {
  id: string;
  number: string;
  subject: string;
  status: string;
  priority: string;
  slaDueAt: string | null;
  resolvedAt: string | null;
  customer: { id: string; name: string };
  assignee: { id: string; name: string } | null;
  createdAt: string;
  _count?: { comments: number };
}

interface QueueStats {
  openByPriority: Array<{ priority: string; count: number }>;
  slaBreached: number;
  resolvedLast7Days: number;
}

const PRIORITY_COLORS: Record<string, string> = {
  URGENT: 'bg-rose-500/15 text-rose-300',
  HIGH: 'bg-amber-500/15 text-amber-300',
  MEDIUM: 'bg-blue-500/15 text-blue-300',
  LOW: 'bg-slate-500/15 text-slate-300',
};

const STATUS_COLORS: Record<string, string> = {
  OPEN: 'bg-slate-500/15 text-slate-300',
  ASSIGNED: 'bg-blue-500/15 text-blue-300',
  IN_PROGRESS: 'bg-violet-500/15 text-violet-300',
  WAITING: 'bg-amber-500/15 text-amber-300',
  RESOLVED: 'bg-emerald-500/15 text-emerald-300',
  CLOSED: 'bg-slate-500/15 text-slate-400',
};

export function SupportPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);

  const { data: stats } = useQuery({
    queryKey: ['support', 'stats'],
    queryFn: ({ signal }) => apiGet<QueueStats>('/support/queue-stats', signal),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['support', 'tickets', filter],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Ticket[]; total: number }>(
        `/support/tickets${filter ? `?status=${filter}` : ''}`,
        signal,
      ),
  });

  const resolveMut = useMutation({
    mutationFn: (id: string) => apiPatch(`/support/tickets/${id}`, { status: 'RESOLVED' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['support'] });
      setDetailId(null);
    },
  });

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-white">Support</h1>

      {stats && (
        <div className="flex gap-3 flex-wrap">
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-4 py-3">
            <p className="text-xs text-slate-400 uppercase">Open tickets</p>
            <p className="text-xl font-semibold text-white">
              {stats.openByPriority.reduce((s, p) => s + p.count, 0)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-4 py-3">
            <p className="text-xs text-slate-400 uppercase">SLA breached</p>
            <p className={`text-xl font-semibold ${stats.slaBreached > 0 ? 'text-rose-400' : 'text-white'}`}>
              {stats.slaBreached}
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-4 py-3">
            <p className="text-xs text-slate-400 uppercase">Resolved (7d)</p>
            <p className="text-xl font-semibold text-white">{stats.resolvedLast7Days}</p>
          </div>
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        {['', 'OPEN', 'IN_PROGRESS', 'RESOLVED'].map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              filter === s
                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-400'
                : 'border-slate-800 text-slate-400 hover:border-slate-700'
            }`}
          >
            {s || 'All'}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      ) : (
        <div className="space-y-1.5">
          {(data?.rows ?? []).map((t) => (
            <div
              key={t.id}
              onClick={() => setDetailId(detailId === t.id ? null : t.id)}
              className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 transition-colors hover:border-slate-700"
            >
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-slate-500 w-16">{t.number}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-100">
                  {t.subject}
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${PRIORITY_COLORS[t.priority] ?? ''}`}>
                  {t.priority}
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_COLORS[t.status] ?? ''}`}>
                  {t.status.replace(/_/g, ' ')}
                </span>
                <span className="text-xs text-slate-500">{t.customer.name}</span>
                {t.slaDueAt && new Date(t.slaDueAt) < new Date() && !t.resolvedAt && (
                  <span className="text-xs text-rose-400 font-medium">SLA</span>
                )}
              </div>
              {detailId === t.id && (
                <div className="mt-3 flex items-center gap-3 border-t border-slate-800 pt-3">
                  <span className="text-xs text-slate-500">
                    Created {new Date(t.createdAt).toLocaleDateString()}
                  </span>
                  {t.assignee && (
                    <span className="text-xs text-slate-500">→ {t.assignee.name}</span>
                  )}
                  {t._count && (
                    <span className="text-xs text-slate-500">{t._count.comments} comments</span>
                  )}
                  {!t.resolvedAt && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        resolveMut.mutate(t.id);
                      }}
                      className="ml-auto text-xs text-emerald-400 hover:text-emerald-300"
                      disabled={resolveMut.isPending}
                    >
                      Mark resolved
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          {(data?.rows ?? []).length === 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-12 text-center">
              <p className="text-sm text-slate-500">No tickets.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
