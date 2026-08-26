import { useState } from 'react';

import { InvoicesTab } from './finance/InvoicesTab';
import { ExpensesTab } from './finance/ExpensesTab';

type FinanceTab = 'invoices' | 'expenses';

export function FinancePage() {
  const [tab, setTab] = useState<FinanceTab>('invoices');

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-white">Finance</h1>

      <div className="flex gap-1 border-b border-slate-800">
        {(['invoices', 'expenses'] as const).map((t) => (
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

      {tab === 'invoices' && <InvoicesTab />}
      {tab === 'expenses' && <ExpensesTab />}
    </div>
  );
}
