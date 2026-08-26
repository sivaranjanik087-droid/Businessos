import { type FormEvent, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { apiGet, apiPost, apiPatch } from '../../lib/api-client';
import { Modal, FormField, inputClass, SubmitButton } from '../../components/Modal';
import { ApiClientError } from '../../lib/api-client';

interface Deal {
  id: string;
  title: string;
  stage: string;
  amount: string;
  probability: number;
  expectedCloseDate: string | null;
  customer: { id: string; name: string };
  owner: { id: string; name: string };
  createdAt: string;
}

interface PipelineStage {
  stage: string;
  count: number;
  value: number;
}

interface DealListResponse {
  rows: Deal[];
  total: number;
}

const STAGES = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;

const STAGE_COLORS: Record<string, string> = {
  LEAD: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  QUALIFIED: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  PROPOSAL: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  NEGOTIATION: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  WON: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  LOST: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
};

export function DealsTab() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState('');

  const { data: pipeline } = useQuery({
    queryKey: ['crm', 'deals', 'pipeline'],
    queryFn: ({ signal }) => apiGet<PipelineStage[]>('/crm/deals/pipeline', signal),
  });

  const { data: dealsRes, isLoading } = useQuery({
    queryKey: ['crm', 'deals', filter],
    queryFn: ({ signal }) =>
      apiGet<DealListResponse>(
        `/crm/deals${filter ? `?stage=${filter}` : ''}`,
        signal,
      ),
  });

  const advanceMut = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: string }) =>
      apiPatch(`/crm/deals/${id}`, { stage }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['crm', 'deals'] }),
  });

  const createMut = useMutation({
    mutationFn: (input: {
      title: string;
      customerId: string;
      amount: number;
      expectedCloseDate?: string;
    }) => apiPost('/crm/deals', input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm', 'deals'] });
      setCreateOpen(false);
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Failed'),
  });

  return (
    <div className="space-y-4">
      {/* Pipeline summary */}
      {pipeline && pipeline.length > 0 && (
        <div className="flex gap-2 flex-wrap">
          {STAGES.filter((s) => s !== 'LOST').map((stage) => {
            const p = pipeline.find((x) => x.stage === stage);
            return (
              <button
                key={stage}
                onClick={() => setFilter(filter === stage ? '' : stage)}
                className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                  filter === stage
                    ? 'border-emerald-500/50 bg-emerald-500/10'
                    : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                }`}
              >
                <p className="text-xs font-medium text-slate-400 uppercase">{stage}</p>
                <p className="text-lg font-semibold text-white">{p?.count ?? 0}</p>
                <p className="text-xs text-slate-500">₹{(p?.value ?? 0).toLocaleString()}</p>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button
          onClick={() => setCreateOpen(true)}
          className="shrink-0 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
        >
          + New deal
        </button>
        {filter && (
          <button
            onClick={() => setFilter('')}
            className="text-xs text-slate-400 hover:text-slate-200"
          >
            Clear filter ×
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      ) : (
        <div className="space-y-1.5">
          {(dealsRes?.rows ?? []).map((deal) => (
            <div
              key={deal.id}
              className="flex items-center gap-4 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 transition-colors hover:border-slate-700"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-100 truncate">{deal.title}</p>
                <p className="text-xs text-slate-500">{deal.customer.name}</p>
              </div>
              <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium ${STAGE_COLORS[deal.stage] ?? ''}`}>
                {deal.stage}
              </span>
              <p className="w-24 text-right text-sm font-medium text-slate-200">
                ₹{Number(deal.amount).toLocaleString()}
              </p>
              {deal.stage !== 'WON' && deal.stage !== 'LOST' && (
                <div className="flex gap-1">
                  <button
                    onClick={() => {
                      const idx = STAGES.indexOf(deal.stage as typeof STAGES[number]);
                      const next = STAGES[idx + 1];
                      if (next && idx < STAGES.length - 2) {
                        advanceMut.mutate({ id: deal.id, stage: next });
                      }
                    }}
                    className="text-xs text-slate-500 hover:text-emerald-400"
                  >
                    Advance →
                  </button>
                </div>
              )}
            </div>
          ))}
          {(dealsRes?.rows ?? []).length === 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-12 text-center">
              <p className="text-sm text-slate-500">No deals yet.</p>
            </div>
          )}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New deal">
        <CreateDealForm
          loading={createMut.isPending}
          error={error}
          onSubmit={(input) => {
            setError('');
            createMut.mutate(input);
          }}
        />
      </Modal>
    </div>
  );
}

function CreateDealForm({
  loading,
  error,
  onSubmit,
}: {
  loading: boolean;
  error: string;
  onSubmit: (input: { title: string; customerId: string; amount: number; expectedCloseDate?: string }) => void;
}) {
  const [title, setTitle] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [amount, setAmount] = useState('');
  const [closeDate, setCloseDate] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit({
      title,
      customerId,
      amount: Number(amount),
      ...(closeDate && { expectedCloseDate: new Date(closeDate).toISOString() }),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
          {error}
        </div>
      )}
      <FormField label="Title">
        <input required value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} placeholder="Enterprise plan upsell" />
      </FormField>
      <FormField label="Customer ID">
        <input required value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={inputClass} placeholder="clx..." />
      </FormField>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Amount (₹)">
          <input required type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
        </FormField>
        <FormField label="Expected close">
          <input type="date" value={closeDate} onChange={(e) => setCloseDate(e.target.value)} className={inputClass} />
        </FormField>
      </div>
      <div className="flex justify-end pt-2">
        <SubmitButton loading={loading}>Create</SubmitButton>
      </div>
    </form>
  );
}
