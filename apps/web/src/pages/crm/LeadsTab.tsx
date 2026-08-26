import { type FormEvent, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { apiGet, apiPost, apiDelete } from '../../lib/api-client';
import { DataTable } from '../../components/DataTable';
import { Modal, FormField, inputClass, SubmitButton } from '../../components/Modal';
import { ApiClientError } from '../../lib/api-client';

interface Lead {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  source: string | null;
  status: string;
  createdAt: string;
}

const LEAD_STATUSES: Record<string, string> = {
  NEW: 'bg-slate-500/15 text-slate-300',
  CONTACTED: 'bg-blue-500/15 text-blue-300',
  QUALIFIED: 'bg-violet-500/15 text-violet-300',
  UNQUALIFIED: 'bg-rose-500/15 text-rose-300',
};

export function LeadsTab() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['crm', 'leads'],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Lead[]; total: number }>('/crm/leads', signal),
  });

  const convertMut = useMutation({
    mutationFn: (id: string) => apiPost(`/crm/leads/${id}/convert`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm', 'leads'] });
      qc.invalidateQueries({ queryKey: ['crm', 'customers'] });
      qc.invalidateQueries({ queryKey: ['crm', 'deals'] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiDelete(`/crm/leads/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['crm', 'leads'] }),
  });

  const createMut = useMutation({
    mutationFn: (input: { name: string; email?: string; phone?: string; source?: string }) =>
      apiPost('/crm/leads', input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm', 'leads'] });
      setCreateOpen(false);
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Failed'),
  });

  const columns = [
    {
      key: 'name',
      header: 'Name',
      render: (r: Lead) => <span className="font-medium text-slate-100">{r.name}</span>,
    },
    { key: 'email', header: 'Email', render: (r: Lead) => r.email ?? '—' },
    { key: 'source', header: 'Source', render: (r: Lead) => r.source ?? '—' },
    {
      key: 'status',
      header: 'Status',
      render: (r: Lead) => (
        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${LEAD_STATUSES[r.status] ?? ''}`}>
          {r.status}
        </span>
      ),
    },
    {
      key: 'convert',
      header: '',
      render: (r: Lead) =>
        r.status !== 'CONVERTED' ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              convertMut.mutate(r.id);
            }}
            className="text-xs text-emerald-400 hover:text-emerald-300"
            disabled={convertMut.isPending}
          >
            Convert → Customer
          </button>
        ) : (
          <span className="text-xs text-slate-500">Converted</span>
        ),
      className: 'text-right',
    },
    {
      key: 'actions',
      header: '',
      render: (r: Lead) => (
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (confirm(`Delete lead "${r.name}"?`)) deleteMut.mutate(r.id);
          }}
          className="text-xs text-slate-500 hover:text-rose-400"
        >
          Delete
        </button>
      ),
      className: 'text-right',
    },
  ];

  return (
    <div className="space-y-3">
      <button
        onClick={() => setCreateOpen(true)}
        className="shrink-0 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
      >
        + Add lead
      </button>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      ) : (
        <DataTable
          columns={columns}
          data={data?.rows ?? []}
          keyExtractor={(r) => r.id}
          emptyMessage="No leads yet."
        />
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New lead">
        <CreateLeadForm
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

function CreateLeadForm({
  loading,
  error,
  onSubmit,
}: {
  loading: boolean;
  error: string;
  onSubmit: (input: { name: string; email?: string; phone?: string; source?: string }) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [source, setSource] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit({
      name,
      ...(email && { email }),
      ...(phone && { phone }),
      ...(source && { source }),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
          {error}
        </div>
      )}
      <FormField label="Name">
        <input required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="John Smith" />
      </FormField>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Email">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="john@acme.com" />
        </FormField>
        <FormField label="Phone">
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} placeholder="+1 555 0123" />
        </FormField>
      </div>
      <FormField label="Source">
        <input value={source} onChange={(e) => setSource(e.target.value)} className={inputClass} placeholder="Website, referral, etc." />
      </FormField>
      <div className="flex justify-end pt-2">
        <SubmitButton loading={loading}>Create</SubmitButton>
      </div>
    </form>
  );
}
