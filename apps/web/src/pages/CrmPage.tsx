import { useState } from 'react';

import { CustomersTab } from './crm/CustomersTab';
import { DealsTab } from './crm/DealsTab';
import { LeadsTab } from './crm/LeadsTab';

type CrmTab = 'customers' | 'deals' | 'leads';

const TABS: { key: CrmTab; label: string }[] = [
  { key: 'customers', label: 'Customers' },
  { key: 'deals', label: 'Deals' },
  { key: 'leads', label: 'Leads' },
];

export function CrmPage() {
  const [tab, setTab] = useState<CrmTab>('customers');

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-white">CRM</h1>

      <div className="flex gap-1 border-b border-slate-800">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2.5 text-sm font-medium transition-colors ${
              tab === t.key
                ? 'border-b-2 border-emerald-400 text-emerald-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'customers' && <CustomersTab />}
      {tab === 'deals' && <DealsTab />}
      {tab === 'leads' && <LeadsTab />}
    </div>
  );
}
