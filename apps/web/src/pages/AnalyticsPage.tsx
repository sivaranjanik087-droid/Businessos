import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../lib/api-client';

interface DashboardAnalytics {
  sales: {
    pipeline: Array<{ stage: string; count: number; value: number }>;
    wonThisMonth: { count: number; value: number };
    lostThisMonth: number;
  };
  finance: {
    revenueMonthToDate: number;
    accountsReceivable: { billedOpen: number; partiallyCollected: number };
    expensesMonthToDate: number;
  };
  inventory: { lowStockProducts: number };
  people: { activeEmployees: number; openPositions: number };
  support: { openTickets: number; slaBreached: number };
  insights: Array<{
    id: string;
    category: string;
    severity: string;
    title: string;
    explanation: string;
    recommendedAction: string | null;
    createdAt: string;
  }>;
}

const fmt = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
const inr = (n: number) => `\u20b9${fmt(n)}`;

const STAGE_COLORS: Record<string, string> = {
  LEAD: 'bg-slate-400',
  QUALIFIED: 'bg-sky-400',
  PROPOSAL: 'bg-amber-400',
  NEGOTIATION: 'bg-purple-400',
};

export function AnalyticsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['analytics', 'dashboard'],
    queryFn: ({ signal }) => apiGet<DashboardAnalytics>('/analytics/dashboard', signal),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-white">Analytics</h1>
        <div className="grid grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      </div>
    );
  }

  const d = data!;

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold text-white">Analytics</h1>

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Revenue (MTD)" value={inr(d.finance.revenueMonthToDate)} accent="emerald" />
        <KpiCard label="Won deals (MTD)" value={`${d.sales.wonThisMonth.count} \u00b7 ${inr(d.sales.wonThisMonth.value)}`} accent="sky" />
        <KpiCard label="Open tickets" value={`${d.support.openTickets} open`} badge={d.support.slaBreached > 0 ? `${d.support.slaBreached} SLA breached` : undefined} />
        <KpiCard label="Headcount" value={`${d.people.activeEmployees} active`} badge={d.people.openPositions > 0 ? `${d.people.openPositions} openings` : undefined} />
      </div>

      {/* Second KPI row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Expenses (MTD)" value={inr(d.finance.expensesMonthToDate)} accent="rose" />
        <KpiCard
          label="Accounts Receivable"
          value={inr(d.finance.accountsReceivable.billedOpen - d.finance.accountsReceivable.partiallyCollected)}
        />
        <KpiCard label="Low stock" value={`${d.inventory.lowStockProducts} products`} badge={d.inventory.lowStockProducts > 3 ? 'Attention' : undefined} />
        <KpiCard label="Deals lost (MTD)" value={String(d.sales.lostThisMonth)} accent="slate" />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        {/* Pipeline breakdown */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-3">
          <h2 className="mb-4 text-sm font-medium text-slate-300">Sales Pipeline</h2>
          {d.sales.pipeline.length === 0 ? (
            <p className="text-sm text-slate-500">No open deals.</p>
          ) : (
            <div className="space-y-3">
              {d.sales.pipeline.map((p) => {
                const maxVal = Math.max(...d.sales.pipeline.map((x) => x.value), 1);
                const pct = Math.round((p.value / maxVal) * 100);
                return (
                  <div key={p.stage}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-slate-300">{p.stage}</span>
                      <span className="text-slate-400">{p.count} deals \u00b7 {inr(p.value)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${STAGE_COLORS[p.stage] ?? 'bg-slate-500'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* AI Insights */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-2">
          <h2 className="mb-4 text-sm font-medium text-slate-300">AI Insights</h2>
          {d.insights.length === 0 ? (
            <p className="text-sm text-slate-500">No pending insights.</p>
          ) : (
            <div className="space-y-3">
              {d.insights.map((ins) => (
                <div key={ins.id} className="rounded-lg border border-slate-800/50 bg-slate-800/20 p-3">
                  <div className="flex items-center gap-2">
                    <SeverityBadge severity={ins.severity} />
                    <span className="text-xs font-medium text-slate-200">{ins.title}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400 leading-relaxed">{ins.explanation}</p>
                  {ins.recommendedAction && (
                    <p className="mt-1 text-xs text-emerald-400/80">{ins.recommendedAction}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Finance summary table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="mb-4 text-sm font-medium text-slate-300">Finance Summary</h2>
        <div className="grid grid-cols-3 gap-4 text-center">
          <div>
            <p className="text-xs text-slate-400">Revenue collected</p>
            <p className="mt-1 text-lg font-semibold text-emerald-400">{inr(d.finance.revenueMonthToDate)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Expenses incurred</p>
            <p className="mt-1 text-lg font-semibold text-rose-400">{inr(d.finance.expensesMonthToDate)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Net</p>
            <p className={`mt-1 text-lg font-semibold ${d.finance.revenueMonthToDate - d.finance.expensesMonthToDate >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {inr(d.finance.revenueMonthToDate - d.finance.expensesMonthToDate)}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiCard({ label, value, accent, badge }: { label: string; value: string; accent?: string; badge?: string }) {
  const border: Record<string, string> = {
    emerald: 'border-emerald-500/20',
    sky: 'border-sky-500/20',
    rose: 'border-rose-500/20',
    slate: 'border-slate-700',
  };
  return (
    <div className={`rounded-xl border ${border[accent ?? 'slate'] ?? 'border-slate-800'} bg-slate-900/60 p-4`}>
      <p className="text-xs text-slate-400">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-100">{value}</p>
      {badge && (
        <p className="mt-1 inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
          {badge}
        </p>
      )}
    </div>
  );
}

function SeverityBadge({ severity }: { severity: string }) {
  const cls =
    severity === 'HIGH'
      ? 'bg-rose-500/15 text-rose-300'
      : severity === 'MEDIUM'
        ? 'bg-amber-500/15 text-amber-300'
        : 'bg-sky-500/15 text-sky-300';
  return (
    <span className={`inline-block rounded-full px-1.5 py-0.5 text-[10px] font-medium ${cls}`}>
      {severity}
    </span>
  );
}
