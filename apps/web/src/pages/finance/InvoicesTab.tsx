import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { apiGet, apiPost } from '../../lib/api-client';

interface Invoice {
  id: string;
  number: string;
  status: string;
  total: string;
  amountPaid: string;
  dueDate: string;
  customer: { id: string; name: string };
  createdAt: string;
}

const STATUS_COLORS: Record<string, string> = {
  DRAFT: 'bg-slate-500/15 text-slate-300',
  SENT: 'bg-blue-500/15 text-blue-300',
  PAID: 'bg-emerald-500/15 text-emerald-300',
  PARTIALLY_PAID: 'bg-amber-500/15 text-amber-300',
  OVERDUE: 'bg-rose-500/15 text-rose-300',
};

export function InvoicesTab() {
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['finance', 'invoices'],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Invoice[]; total: number }>('/finance/invoices', signal),
  });

  const markPaidMut = useMutation({
    mutationFn: (invoiceId: string) =>
      apiPost('/finance/payments', { invoiceId, amount: Number(data?.rows.find((i) => i.id === invoiceId)?.total ?? 0) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['finance', 'invoices'] }),
  });

  return (
    <div className="space-y-3">
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800">
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Number</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Customer</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Total</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Paid</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Status</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Due</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {(data?.rows ?? []).map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-medium text-slate-100">{inv.number}</td>
                  <td className="px-4 py-3 text-slate-300">{inv.customer.name}</td>
                  <td className="px-4 py-3 text-slate-200">₹{Number(inv.total).toLocaleString()}</td>
                  <td className="px-4 py-3 text-slate-200">₹{Number(inv.amountPaid).toLocaleString()}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_COLORS[inv.status] ?? ''}`}>
                      {inv.status.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-400">
                    {new Date(inv.dueDate).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {inv.status !== 'PAID' && (
                      <button
                        onClick={() => markPaidMut.mutate(inv.id)}
                        className="text-xs text-emerald-400 hover:text-emerald-300"
                        disabled={markPaidMut.isPending}
                      >
                        Mark paid
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(data?.rows ?? []).length === 0 && (
            <div className="p-12 text-center text-sm text-slate-500">No invoices yet.</div>
          )}
        </div>
      )}
    </div>
  );
}
