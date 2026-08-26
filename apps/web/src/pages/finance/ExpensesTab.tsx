import { useQuery } from '@tanstack/react-query';

import { apiGet } from '../../lib/api-client';

interface Expense {
  id: string;
  amount: string;
  vendorName: string | null;
  description: string | null;
  incurredAt: string;
  category: { id: string; name: string };
}

export function ExpensesTab() {
  const { data, isLoading } = useQuery({
    queryKey: ['finance', 'expenses'],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Expense[]; total: number }>('/finance/expenses', signal),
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
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Vendor</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Category</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Amount</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Description</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {(data?.rows ?? []).map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-medium text-slate-100">{exp.vendorName ?? '—'}</td>
                  <td className="px-4 py-3 text-slate-300">{exp.category.name}</td>
                  <td className="px-4 py-3 text-slate-200">₹{Number(exp.amount).toLocaleString()}</td>
                  <td className="px-4 py-3 text-xs text-slate-400 max-w-xs truncate">{exp.description ?? '—'}</td>
                  <td className="px-4 py-3 text-xs text-slate-400">{new Date(exp.incurredAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(data?.rows ?? []).length === 0 && (
            <div className="p-12 text-center text-sm text-slate-500">No expenses recorded.</div>
          )}
        </div>
      )}
    </div>
  );
}
