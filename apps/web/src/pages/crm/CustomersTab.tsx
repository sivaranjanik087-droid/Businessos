import { type FormEvent, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { apiGet, apiPost, apiDelete } from '../../lib/api-client';
import { DataTable } from '../../components/DataTable';
import { Modal, FormField, inputClass, SubmitButton } from '../../components/Modal';
import { ApiClientError } from '../../lib/api-client';

interface Customer {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  createdAt: string;
  _count?: { contacts: number; deals: number; activities: number };
}

export function CustomersTab() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editCustomer, setEditCustomer] = useState<Customer | null>(null);
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['crm', 'customers', search],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Customer[]; total: number }>(
        `/crm/customers?${search ? `search=${encodeURIComponent(search)}` : ''}`,
        signal,
      ),
  });

  const createMut = useMutation({
    mutationFn: (input: { name: string; email?: string; phone?: string; company?: string }) =>
      apiPost('/crm/customers', input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm', 'customers'] });
      setCreateOpen(false);
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Failed'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiDelete(`/crm/customers/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['crm', 'customers'] }),
  });

  const columns = [
    {
      key: 'name',
      header: 'Name',
      render: (r: Customer) => (
        <span className="font-medium text-slate-100">{r.name}</span>
      ),
    },
    { key: 'email', header: 'Email', render: (r: Customer) => r.email ?? '—' },
    { key: 'phone', header: 'Phone', render: (r: Customer) => r.phone ?? '—' },
    { key: 'company', header: 'Company', render: (r: Customer) => r.company ?? '—' },
    {
      key: 'deals',
      header: 'Deals',
      render: (r: Customer) => r._count?.deals ?? 0,
      className: 'text-right',
    },
    {
      key: 'actions',
      header: '',
      render: (r: Customer) => (
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (confirm(`Delete "${r.name}"?`)) deleteMut.mutate(r.id);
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
      <div className="flex items-center gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customers…"
          className="w-full max-w-sm rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500"
        />
        <button
          onClick={() => setCreateOpen(true)}
          className="shrink-0 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
        >
          + Add customer
        </button>
      </div>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      ) : (
        <DataTable
          columns={columns}
          data={data?.rows ?? []}
          keyExtractor={(r) => r.id}
          emptyMessage="No customers yet. Create your first one."
        />
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New customer">
        <CreateCustomerForm
          loading={createMut.isPending}
          error={error}
          onSubmit={(input) => {
            setError('');
            createMut.mutate(input);
          }}
        />
      </Modal>

      {editCustomer && (
        <Modal
          open
          onClose={() => setEditCustomer(null)}
          title={`Edit ${editCustomer.name}`}
        >
          <p className="text-sm text-slate-400">Edit functionality coming soon.</p>
        </Modal>
      )}
    </div>
  );
}

function CreateCustomerForm({
  loading,
  error,
  onSubmit,
}: {
  loading: boolean;
  error: string;
  onSubmit: (input: { name: string; email?: string; phone?: string; company?: string }) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit({
      name,
      ...(email && { email }),
      ...(phone && { phone }),
      ...(company && { company }),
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
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={inputClass}
          placeholder="Acme Corp"
        />
      </FormField>
      <FormField label="Email">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
          placeholder="contact@acme.com"
        />
      </FormField>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Phone">
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={inputClass}
            placeholder="+1 555 0123"
          />
        </FormField>
        <FormField label="Company">
          <input
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            className={inputClass}
            placeholder="Acme Inc."
          />
        </FormField>
      </div>
      <div className="flex justify-end pt-2">
        <SubmitButton loading={loading}>Create</SubmitButton>
      </div>
    </form>
  );
}
