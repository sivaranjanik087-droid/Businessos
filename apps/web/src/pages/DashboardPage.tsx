import { useQuery } from '@tanstack/react-query';

import { apiGet } from '../lib/api-client';
import { useAuth } from '../lib/auth-context';

interface DashboardData {
  sales: {
    pipeline: Array<{ stage: string; count: number; value: number }>;
    wonThisMonth: { count: number; value: number };
  };
  finance: {
    revenueMonthToDate: number;
    expensesMonthToDate: number;
    accountsReceivable: { billedOpen: number };
  };
  inventory: { lowStockProducts: number };
  people: { activeEmployees: number; openPositions: number };
  support: { openTickets: number; slaBreached: number };
  insights: Array<{
    id: string;
    category: string;
    severity: string;
    title: string;
  }>;
}

function StatCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string | number;
  detail?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <p className="text-xs font-medium text-slate-400 uppercase tracking-wide">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-white">{value}</p>
      {detail && <p className="mt-0.5 text-xs text-slate-500">{detail}</p>}
    </div>
  );
}

function InsightBadge({ severity }: { severity: string }) {
  const colors: Record<string, string> = {
    CRITICAL: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    WARNING: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    INFO: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  };
  return (
    <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${colors[severity] ?? colors.INFO}`}>
      {severity}
    </span>
  );
}

export function DashboardPage() {
  const { user } = useAuth();

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard'],
    queryFn: ({ signal }) => apiGet<DashboardData>('/analytics/dashboard', signal),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">
          Welcome back, {user?.name?.split(' ')[0] ?? 'there'}
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Here is what is happening in your business today.
        </p>
      </div>

      {isLoading && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          ))}
        </div>
      )}

      {data && (
        <>
          <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label="Revenue (MTD)"
              value={`₹${data.finance.revenueMonthToDate.toLocaleString()}`}
            />
            <StatCard
              label="Expenses (MTD)"
              value={`₹${data.finance.expensesMonthToDate.toLocaleString()}`}
            />
            <StatCard
              label="Open Deals"
              value={data.sales.pipeline.reduce((s, p) => s + p.count, 0)}
              detail={`Won ${data.sales.wonThisMonth.count} this month`}
            />
            <StatCard
              label="Open Tickets"
              value={data.support.openTickets}
              detail={
                data.support.slaBreached > 0
                  ? `${data.support.slaBreached} breached`
                  : 'All within SLA'
              }
            />
          </section>

          <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label="Accounts Receivable"
              value={`₹${data.finance.accountsReceivable.billedOpen.toLocaleString()}`}
            />
            <StatCard
              label="Team"
              value={data.people.activeEmployees}
              detail={
                data.people.openPositions > 0
                  ? `${data.people.openPositions} open positions`
                  : undefined
              }
            />
            <StatCard
              label="Low Stock"
              value={data.inventory.lowStockProducts}
              detail={data.inventory.lowStockProducts > 0 ? 'Action needed' : 'All good'}
            />
            <StatCard
              label="Deals Won (MTD)"
              value={data.sales.wonThisMonth.count}
              detail={`₹${data.sales.wonThisMonth.value.toLocaleString()}`}
            />
          </section>

          {data.insights.length > 0 && (
            <section>
              <h2 className="mb-3 text-sm font-medium text-slate-300">Active Insights</h2>
              <div className="space-y-2">
                {data.insights.map((insight) => (
                  <div
                    key={insight.id}
                    className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3"
                  >
                    <InsightBadge severity={insight.severity} />
                    <span className="text-sm text-slate-200">{insight.title}</span>
                    <span className="ml-auto text-xs text-slate-500">{insight.category}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
