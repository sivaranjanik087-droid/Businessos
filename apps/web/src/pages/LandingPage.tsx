import { Link } from 'react-router';
import { useAuth } from '../lib/auth-context';

const FEATURES = [
  {
    icon: '◎',
    title: 'CRM & Sales',
    desc: 'Manage contacts, track deals through your pipeline, convert leads — all in one place.',
  },
  {
    icon: '₿',
    title: 'Finance',
    desc: 'Invoicing, payments, expense tracking, and accounts receivable at a glance.',
  },
  {
    icon: '⊞',
    title: 'Inventory',
    desc: 'Products, warehouses, stock levels with automatic low-stock alerts.',
  },
  {
    icon: '☺',
    title: 'People & HR',
    desc: 'Departments, employees, job openings, candidates, and application tracking.',
  },
  {
    icon: '✉',
    title: 'Support',
    desc: 'Ticket management with SLA tracking, priorities, and resolution workflows.',
  },
  {
    icon: '◉',
    title: 'Analytics',
    desc: 'Cross-domain dashboards — revenue, pipeline, headcount, support health — in real time.',
  },
  {
    icon: '⚡',
    title: 'AI Copilot',
    desc: 'Ask questions about your business. Get insights, recommendations, and take actions.',
  },
  {
    icon: '🔑',
    title: 'Multi-Tenant',
    desc: 'Full row-level data isolation. Your data never touches another tenant. Ever.',
  },
];

const STEPS = [
  { num: '01', title: 'Connect your data', desc: 'Set up your organization, invite your team, import your existing data.' },
  { num: '02', title: 'Run your operations', desc: 'Manage sales, finance, inventory, HR, and support from a single workspace.' },
  { num: '03', title: 'Let AI do the heavy lifting', desc: 'Ask the copilot for insights, generate reports, automate repetitive decisions.' },
];

export function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-full bg-slate-950 text-slate-200">
      {/* ---- Nav ---- */}
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-sm font-bold text-emerald-400">
            B
          </span>
          <span className="text-sm font-semibold tracking-tight text-white">BusinessOS AI</span>
        </div>
        <div className="flex items-center gap-4">
          {user ? (
            <Link
              to="/dashboard"
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-500"
            >
              Dashboard
            </Link>
          ) : (
            <>
              <Link to="/login" className="text-sm text-slate-400 transition-colors hover:text-white">
                Sign in
              </Link>
              <Link
                to="/register"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-500"
              >
                Get started
              </Link>
            </>
          )}
        </div>
      </nav>

      {/* ---- Hero ---- */}
      <section className="mx-auto max-w-6xl px-6 pb-20 pt-16 text-center md:pt-24">
        <div className="mx-auto max-w-3xl">
          <span className="mb-4 inline-block rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
            Now in early access
          </span>
          <h1 className="mt-4 text-4xl font-bold tracking-tight text-white md:text-6xl">
            Run your business from one{' '}
            <span className="text-emerald-400">intelligent workspace</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-slate-400">
            Sales, finance, inventory, HR, support and analytics — unified in a single platform
            with an AI copilot that turns your business data into decisions and actions.
          </p>
          <div className="mt-8 flex items-center justify-center gap-4">
            <Link
              to="/register"
              className="rounded-lg bg-emerald-600 px-6 py-3 text-sm font-medium text-white transition-colors hover:bg-emerald-500"
            >
              Start for free
            </Link>
            <a
              href="#features"
              className="rounded-lg border border-slate-800 px-6 py-3 text-sm font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-white"
            >
              See features
            </a>
          </div>
        </div>

        {/* Platform preview (text-based mock) */}
        <div className="mx-auto mt-16 max-w-4xl overflow-hidden rounded-xl border border-slate-800 bg-slate-900/80 shadow-2xl">
          <div className="flex items-center gap-1.5 border-b border-slate-800 px-4 py-3">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-700" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-700" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-700" />
          </div>
          <div className="grid grid-cols-4 gap-px bg-slate-800/50 p-4 text-left">
            <div className="col-span-1 space-y-1 border-r border-slate-800 pr-4">
              <div className="flex items-center gap-2 rounded-md bg-emerald-500/10 px-2 py-1.5 text-xs text-emerald-400">
                <span>◈</span> Dashboard
              </div>
              {['CRM', 'Finance', 'Inventory', 'People', 'Support', 'Analytics', 'AI'].map((l) => (
                <div key={l} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-slate-500">
                  {l}
                </div>
              ))}
            </div>
            <div className="col-span-3 pl-4">
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: 'Revenue', value: '₹12.4L', color: 'text-emerald-400' },
                  { label: 'Open deals', value: '23', color: 'text-sky-400' },
                  { label: 'Tickets', value: '7', color: 'text-amber-400' },
                ].map((k) => (
                  <div key={k.label} className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
                    <p className="text-[10px] text-slate-500">{k.label}</p>
                    <p className={`mt-0.5 text-lg font-semibold ${k.color}`}>{k.value}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 h-16 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
                <p className="text-[10px] text-slate-500">Sales Pipeline</p>
                <div className="mt-2 flex gap-1">
                  {['bg-slate-600', 'bg-sky-500', 'bg-amber-500', 'bg-purple-500'].map((c, i) => (
                    <div key={i} className={`h-2 rounded-full ${c}`} style={{ width: `${30 - i * 5}%` }} />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---- Features ---- */}
      <section id="features" className="border-t border-slate-800 bg-slate-950">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="text-center text-3xl font-bold tracking-tight text-white">
            Everything you need to run your business
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-center text-slate-400">
            Eight integrated modules that replace a dozen separate tools.
          </p>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <div
                key={f.title}
                className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 transition-colors hover:border-slate-700"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-sm text-emerald-400">
                  {f.icon}
                </span>
                <h3 className="mt-3 text-sm font-semibold text-white">{f.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---- How it works ---- */}
      <section className="border-t border-slate-800">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="text-center text-3xl font-bold tracking-tight text-white">
            Up and running in minutes
          </h2>
          <div className="mt-12 grid gap-8 md:grid-cols-3">
            {STEPS.map((s) => (
              <div key={s.num} className="text-center">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10 text-sm font-bold text-emerald-400">
                  {s.num}
                </span>
                <h3 className="mt-4 text-sm font-semibold text-white">{s.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---- Pricing ---- */}
      <section className="border-t border-slate-800">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="text-center text-3xl font-bold tracking-tight text-white">
            Simple, transparent pricing
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-center text-slate-400">
            Start free. Scale as you grow. No hidden fees.
          </p>
          <div className="mx-auto mt-12 grid max-w-3xl gap-4 md:grid-cols-3">
            {[
              {
                tier: 'Free',
                price: '₹0',
                period: 'forever',
                features: ['3 users', 'Basic CRM', '100 invoices/mo', 'Community support'],
                cta: 'Get started',
                highlight: false,
              },
              {
                tier: 'Pro',
                price: '₹2,999',
                period: '/month',
                features: ['20 users', 'All modules', 'AI Copilot', 'Priority support', 'API access'],
                cta: 'Start free trial',
                highlight: true,
              },
              {
                tier: 'Enterprise',
                price: 'Custom',
                period: '',
                features: ['Unlimited users', 'Custom integrations', 'Dedicated support', 'SLA guarantee', 'SSO / SAML'],
                cta: 'Contact sales',
                highlight: false,
              },
            ].map((p) => (
              <div
                key={p.tier}
                className={`rounded-xl border p-6 ${
                  p.highlight
                    ? 'border-emerald-500/30 bg-emerald-500/5'
                    : 'border-slate-800 bg-slate-900/60'
                }`}
              >
                <h3 className="text-sm font-semibold text-white">{p.tier}</h3>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-3xl font-bold text-white">{p.price}</span>
                  {p.period && <span className="text-xs text-slate-500">{p.period}</span>}
                </div>
                <ul className="mt-5 space-y-2">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="text-emerald-400">&#10003;</span>
                      {f}
                    </li>
                  ))}
                </ul>
                <Link
                  to="/register"
                  className={`mt-6 block rounded-lg px-4 py-2.5 text-center text-sm font-medium transition-colors ${
                    p.highlight
                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                      : 'border border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  {p.cta}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---- CTA ---- */}
      <section className="border-t border-slate-800">
        <div className="mx-auto max-w-6xl px-6 py-20 text-center">
          <h2 className="text-3xl font-bold tracking-tight text-white">
            Ready to run your business smarter?
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-slate-400">
            Join early access and get the full platform free during the launch period.
          </p>
          <Link
            to="/register"
            className="mt-8 inline-block rounded-lg bg-emerald-600 px-8 py-3 text-sm font-medium text-white transition-colors hover:bg-emerald-500"
          >
            Get started for free
          </Link>
        </div>
      </section>

      {/* ---- Footer ---- */}
      <footer className="border-t border-slate-800">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6 text-xs text-slate-600">
          <span>&copy; {new Date().getFullYear()} BusinessOS AI. All rights reserved.</span>
          <span className="flex items-center gap-1.5">
            <span className="flex h-5 w-5 items-center justify-center rounded bg-emerald-500/15 text-[10px] font-bold text-emerald-400">
              B
            </span>
            Built with AI
          </span>
        </div>
      </footer>
    </div>
  );
}
