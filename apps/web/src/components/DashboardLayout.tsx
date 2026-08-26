import { useState, useEffect, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/auth-context';
import { apiGet, apiPatch } from '../lib/api-client';

interface SearchResult {
  entityType: string;
  entityId: string;
  title: string;
  subtitle: string | null;
  url: string;
}

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: '◈' },
  { to: '/crm', label: 'CRM', icon: '◎' },
  { to: '/finance', label: 'Finance', icon: '₿' },
  { to: '/inventory', label: 'Inventory', icon: '⊞' },
  { to: '/hr', label: 'People', icon: '☺' },
  { to: '/support', label: 'Support', icon: '✉' },
  { to: '/analytics', label: 'Analytics', icon: '◉' },
  { to: '/ai', label: 'AI Copilot', icon: '⚡' },
];

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [showNotifs, setShowNotifs] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  const { data: searchData } = useQuery({
    queryKey: ['search', searchQuery],
    queryFn: ({ signal }) =>
      apiGet<SearchResult[]>(`/search?q=${encodeURIComponent(searchQuery)}`, signal),
    enabled: searchQuery.length >= 2,
    staleTime: 5000,
  });

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowSearch(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Array<{ id: string; type: string; title: string; body: string | null; readAt: string | null; createdAt: string }>; unread: number }>('/notifications', signal),
    refetchInterval: 30_000,
  });

  const markReadMut = useMutation({
    mutationFn: (id: string) => apiPatch(`/notifications/${id}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAllReadMut = useMutation({
    mutationFn: () => apiPatch('/notifications/read-all'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  return (
    <div className="flex h-full">
      <aside className="flex w-56 shrink-0 flex-col border-r border-slate-800 bg-slate-950">
        <div className="flex h-14 items-center gap-2.5 border-b border-slate-800 px-4">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-xs font-bold text-emerald-400">
            B
          </span>
          <span className="text-sm font-semibold tracking-tight text-slate-100">
            BusinessOS
          </span>
        </div>

        <nav className="flex-1 space-y-0.5 p-2">
          {NAV_ITEMS.map((item) => {
            const active =
              location.pathname === item.to || location.pathname.startsWith(item.to + '/');
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                  active
                    ? 'bg-emerald-500/10 text-emerald-400'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                <span className="w-4 text-center text-xs">{item.icon}</span>
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-3">
          <div className="flex items-center gap-2.5 px-1">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-800 text-xs font-medium text-slate-300">
              {user?.name?.charAt(0)?.toUpperCase() ?? '?'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-slate-200">{user?.name}</p>
              <p className="truncate text-xs text-slate-500">{user?.organization?.name}</p>
            </div>
          </div>
          <button
            onClick={logout}
            className="mt-2 w-full rounded-lg border border-slate-800 px-3 py-1.5 text-xs text-slate-400 transition-colors hover:border-slate-700 hover:text-slate-200"
          >
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-slate-800 px-6">
          <div ref={searchRef} className="relative flex-1 max-w-md">
            <div className="relative">
              <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
              </svg>
              <input
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setShowSearch(true); }}
                onFocus={() => searchQuery.length >= 2 && setShowSearch(true)}
                placeholder="Search customers, deals, tickets..."
                className="w-full rounded-lg border border-slate-800 bg-slate-900 py-1.5 pl-9 pr-3 text-sm text-slate-200 placeholder-slate-500 outline-none focus:border-slate-700"
              />
            </div>
            {showSearch && searchQuery.length >= 2 && (searchData ?? []).length > 0 && (
              <div className="absolute left-0 top-full z-50 mt-2 w-full rounded-xl border border-slate-800 bg-slate-900 shadow-2xl">
                <div className="max-h-80 overflow-auto">
                  {searchData!.map((r) => (
                    <button
                      key={`${r.entityType}-${r.entityId}`}
                      onClick={() => { navigate(r.url); setShowSearch(false); setSearchQuery(''); }}
                      className="flex w-full items-center gap-3 border-b border-slate-800/50 px-4 py-2.5 text-left transition-colors hover:bg-slate-800/30"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-slate-800 text-[10px] font-medium text-slate-400 uppercase">
                        {r.entityType.charAt(0)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-slate-200">{r.title}</p>
                        {r.subtitle && <p className="truncate text-xs text-slate-500">{r.subtitle}</p>}
                      </div>
                      <span className="text-[10px] text-slate-600">{r.entityType}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="flex items-center gap-3">
            <div className="relative">
              <button
                onClick={() => setShowNotifs(!showNotifs)}
                className="relative rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-200"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
                </svg>
                {(notifData?.unread ?? 0) > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-[10px] font-bold text-white">
                    {notifData!.unread > 9 ? '9+' : notifData!.unread}
                  </span>
                )}
              </button>

              {showNotifs && (
                <div className="absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-slate-800 bg-slate-900 shadow-2xl">
                  <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                    <span className="text-xs font-medium text-slate-300">Notifications</span>
                    {(notifData?.unread ?? 0) > 0 && (
                      <button
                        onClick={() => markAllReadMut.mutate()}
                        className="text-xs text-emerald-400 hover:text-emerald-300"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-auto">
                    {(notifData?.rows ?? []).length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">No notifications</div>
                    ) : (
                      notifData!.rows.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => {
                            if (!n.readAt) markReadMut.mutate(n.id);
                          }}
                          className={`cursor-pointer border-b border-slate-800/50 px-4 py-3 transition-colors hover:bg-slate-800/30 ${
                            !n.readAt ? 'bg-emerald-500/5' : ''
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            {!n.readAt && (
                              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-slate-200">{n.title}</p>
                              {n.body && <p className="mt-0.5 text-xs text-slate-500 truncate">{n.body}</p>}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
            <span className="rounded-full border border-slate-800 px-3 py-1 text-xs text-slate-500">
              {user?.organization?.plan?.toUpperCase() ?? 'FREE'}
            </span>
          </div>
        </header>
        <main className="flex-1 overflow-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
