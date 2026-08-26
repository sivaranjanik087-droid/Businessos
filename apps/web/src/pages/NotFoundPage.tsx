import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-4 px-6">
      <p className="text-sm font-medium tracking-wide text-emerald-400 uppercase">
        404
      </p>
      <h1 className="text-2xl font-semibold text-white">Page not found</h1>
      <p className="max-w-sm text-center text-sm text-slate-400">
        The page you are looking for does not exist or has been moved.
      </p>
      <Link
        to="/"
        className="mt-2 rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-400"
      >
        Back to home
      </Link>
    </main>
  );
}
