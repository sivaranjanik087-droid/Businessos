import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost, apiPatch, apiDelete } from '../lib/api-client';
import { Modal, FormField, inputClass, SubmitButton } from '../components/Modal';
import { ApiClientError } from '../lib/api-client';

interface Department {
  id: string;
  name: string;
  manager: { id: string; firstName: string; lastName: string } | null;
  _count: { employees: number };
}

interface Employee {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  employmentType: string | null;
  salary: string | null;
  status: string;
  department: { id: string; name: string } | null;
}

interface JobOpening {
  id: string;
  title: string;
  description: string | null;
  status: string;
  openedAt: string;
  targetHireDate: string | null;
  department: { id: string; name: string } | null;
  _count: { applications: number };
}

type HrTab = 'employees' | 'departments' | 'openings';

export function HrPage() {
  const [tab, setTab] = useState<HrTab>('employees');

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-white">People</h1>
      <div className="flex gap-1 border-b border-slate-800">
        {(['employees', 'departments', 'openings'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2.5 text-sm font-medium capitalize transition-colors ${
              tab === t
                ? 'border-b-2 border-emerald-400 text-emerald-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === 'employees' && <EmployeesTab />}
      {tab === 'departments' && <DepartmentsTab />}
      {tab === 'openings' && <OpeningsTab />}
    </div>
  );
}

/* ---------- Employees ---------- */

function EmployeesTab() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['hr', 'employees'],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Employee[]; total: number }>('/hr/employees', signal),
  });

  const createMut = useMutation({
    mutationFn: (input: { firstName: string; lastName: string; email?: string; jobTitle?: string; departmentId?: string; employmentType?: string }) =>
      apiPost('/hr/employees', input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr', 'employees'] });
      setCreateOpen(false);
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Failed'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiDelete(`/hr/employees/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'employees'] }),
  });

  const statusBadge = (s: string) => {
    if (s === 'ACTIVE') return 'bg-emerald-500/15 text-emerald-300';
    if (s === 'TERMINATED') return 'bg-rose-500/15 text-rose-300';
    return 'bg-slate-500/15 text-slate-300';
  };

  return (
    <div className="space-y-3">
      <button onClick={() => setCreateOpen(true)} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500">
        + Add employee
      </button>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800">
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Name</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Email</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Job title</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Department</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Type</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {(data?.rows ?? []).map((e) => (
                <tr key={e.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-medium text-slate-100">{e.firstName} {e.lastName}</td>
                  <td className="px-4 py-3 text-slate-400">{e.email ?? '\u2014'}</td>
                  <td className="px-4 py-3 text-slate-300">{e.jobTitle ?? '\u2014'}</td>
                  <td className="px-4 py-3 text-slate-300">{e.department?.name ?? '\u2014'}</td>
                  <td className="px-4 py-3 text-slate-400">{e.employmentType ?? '\u2014'}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${statusBadge(e.status)}`}>
                      {e.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => { if (confirm(`Remove ${e.firstName}?`)) deleteMut.mutate(e.id); }}
                      className="text-xs text-slate-500 hover:text-rose-400"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(data?.rows ?? []).length === 0 && (
            <div className="p-12 text-center text-sm text-slate-500">No employees yet.</div>
          )}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New employee">
        <CreateEmployeeForm loading={createMut.isPending} error={error} onSubmit={(i) => { setError(''); createMut.mutate(i); }} />
      </Modal>
    </div>
  );
}

function CreateEmployeeForm({ loading, error, onSubmit }: { loading: boolean; error: string; onSubmit: (i: { firstName: string; lastName: string; email?: string; jobTitle?: string; departmentId?: string; employmentType?: string }) => void }) {
  const [firstName, setFirst] = useState('');
  const [lastName, setLast] = useState('');
  const [email, setEmail] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [employmentType, setEmpType] = useState('');
  const { data: depts } = useQuery({ queryKey: ['hr', 'departments'], queryFn: ({ signal }) => apiGet<{ rows: Department[] }>('/hr/departments', signal) });
  const [departmentId, setDeptId] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({ firstName, lastName, ...(email && { email }), ...(jobTitle && { jobTitle }), ...(departmentId && { departmentId }), ...(employmentType && { employmentType }) });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">{error}</div>}
      <div className="grid grid-cols-2 gap-3">
        <FormField label="First name"><input required value={firstName} onChange={(e) => setFirst(e.target.value)} className={inputClass} /></FormField>
        <FormField label="Last name"><input required value={lastName} onChange={(e) => setLast(e.target.value)} className={inputClass} /></FormField>
      </div>
      <FormField label="Email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="alice@example.com" /></FormField>
      <FormField label="Job title"><input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className={inputClass} placeholder="Software Engineer" /></FormField>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Department">
          <select value={departmentId} onChange={(e) => setDeptId(e.target.value)} className={inputClass}>
            <option value="">None</option>
            {(depts?.rows ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </FormField>
        <FormField label="Type">
          <select value={employmentType} onChange={(e) => setEmpType(e.target.value)} className={inputClass}>
            <option value="">Select...</option>
            <option value="FULL_TIME">Full-time</option>
            <option value="PART_TIME">Part-time</option>
            <option value="CONTRACT">Contract</option>
            <option value="INTERN">Intern</option>
          </select>
        </FormField>
      </div>
      <div className="flex justify-end pt-2"><SubmitButton loading={loading}>Create</SubmitButton></div>
    </form>
  );
}

/* ---------- Departments ---------- */

function DepartmentsTab() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['hr', 'departments'],
    queryFn: ({ signal }) => apiGet<Department[]>('/hr/departments', signal),
  });

  const createMut = useMutation({
    mutationFn: (input: { name: string }) => apiPost('/hr/departments', input),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['hr', 'departments'] }); setCreateOpen(false); },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Failed'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiDelete(`/hr/departments/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'departments'] }),
  });

  const departments = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-3">
      <button onClick={() => setCreateOpen(true)} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500">
        + Add department
      </button>
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800">
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Name</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Manager</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase text-right">Employees</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {departments.map((d) => (
                <tr key={d.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-medium text-slate-100">{d.name}</td>
                  <td className="px-4 py-3 text-slate-300">{d.manager ? `${d.manager.firstName} ${d.manager.lastName}` : '\u2014'}</td>
                  <td className="px-4 py-3 text-right text-slate-200">{d._count.employees}</td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => { if (confirm(`Delete "${d.name}"?`)) deleteMut.mutate(d.id); }} className="text-xs text-slate-500 hover:text-rose-400">Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {departments.length === 0 && <div className="p-12 text-center text-sm text-slate-500">No departments yet.</div>}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New department">
        <CreateDeptForm loading={createMut.isPending} error={error} onSubmit={(name) => { setError(''); createMut.mutate({ name }); }} />
      </Modal>
    </div>
  );
}

function CreateDeptForm({ loading, error, onSubmit }: { loading: boolean; error: string; onSubmit: (name: string) => void }) {
  const [name, setName] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(name); }} className="space-y-3">
      {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">{error}</div>}
      <FormField label="Name"><input required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="Engineering" /></FormField>
      <div className="flex justify-end pt-2"><SubmitButton loading={loading}>Create</SubmitButton></div>
    </form>
  );
}

/* ---------- Job Openings ---------- */

function OpeningsTab() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['hr', 'openings'],
    queryFn: ({ signal }) => apiGet<JobOpening[]>('/hr/job-openings', signal),
  });

  const createMut = useMutation({
    mutationFn: (input: { title: string; departmentId?: string; description?: string }) =>
      apiPost('/hr/job-openings', input),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['hr', 'openings'] }); setCreateOpen(false); },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Failed'),
  });

  const closeMut = useMutation({
    mutationFn: (id: string) => apiPatch(`/hr/job-openings/${id}`, { status: 'CLOSED' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr', 'openings'] }),
  });

  const statusBadge = (s: string) => {
    if (s === 'OPEN') return 'bg-emerald-500/15 text-emerald-300';
    if (s === 'CLOSED') return 'bg-slate-500/15 text-slate-300';
    return 'bg-amber-500/15 text-amber-300';
  };

  return (
    <div className="space-y-3">
      <button onClick={() => setCreateOpen(true)} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500">
        + New opening
      </button>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800">
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Title</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Department</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Status</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase text-right">Applications</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {(data ?? []).map((o) => (
                <tr key={o.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-medium text-slate-100">{o.title}</td>
                  <td className="px-4 py-3 text-slate-300">{o.department?.name ?? '\u2014'}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${statusBadge(o.status)}`}>{o.status}</span>
                  </td>
                  <td className="px-4 py-3 text-right text-slate-200">{o._count.applications}</td>
                  <td className="px-4 py-3 text-right">
                    {o.status === 'OPEN' && (
                      <button onClick={() => closeMut.mutate(o.id)} className="text-xs text-slate-500 hover:text-amber-400">Close</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(data ?? []).length === 0 && <div className="p-12 text-center text-sm text-slate-500">No job openings.</div>}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New job opening">
        <CreateOpeningForm loading={createMut.isPending} error={error} onSubmit={(i) => { setError(''); createMut.mutate(i); }} />
      </Modal>
    </div>
  );
}

function CreateOpeningForm({ loading, error, onSubmit }: { loading: boolean; error: string; onSubmit: (i: { title: string; departmentId?: string; description?: string }) => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const { data: depts } = useQuery({ queryKey: ['hr', 'departments'], queryFn: ({ signal }) => apiGet<{ rows: Department[] }>('/hr/departments', signal) });
  const [departmentId, setDeptId] = useState('');

  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit({ title, ...(departmentId && { departmentId }), ...(description && { description }) }); }} className="space-y-3">
      {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">{error}</div>}
      <FormField label="Title"><input required value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} placeholder="Senior Engineer" /></FormField>
      <FormField label="Department">
        <select value={departmentId} onChange={(e) => setDeptId(e.target.value)} className={inputClass}>
          <option value="">Select...</option>
          {(depts?.rows ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </FormField>
      <FormField label="Description"><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={inputClass} /></FormField>
      <div className="flex justify-end pt-2"><SubmitButton loading={loading}>Create</SubmitButton></div>
    </form>
  );
}
