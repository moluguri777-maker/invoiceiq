import { Database, RefreshCw } from 'lucide-react';

export default function DatabaseBanner({ database, onRetry, retrying }) {
  if (!database || database.connected) return null;

  return (
    <div className="mb-6 rounded-xl border border-amber-400/25 bg-[#121927] p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-400/30 bg-amber-400/10 text-amber-300">
            <Database className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-100">
              MySQL database connection required
            </h3>
            <p className="mt-1 text-sm text-slate-400 leading-relaxed">
              {database.error ||
                'InvoiceIQ stores all invoices, line items, validation checks, and audit logs in MySQL. No placeholder or mock data is displayed.'}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
              <span>Required server environment variables:</span>
              <span className="font-mono text-sky-300">DB_HOST</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-sky-300">DB_PORT</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-sky-300">DB_USER</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-sky-300">DB_PASSWORD</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-sky-300">DB_NAME</span>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Schema initialization runs automatically from <span className="font-mono text-slate-300">backend/config/schema.sql</span> once MySQL is reachable.
            </p>
          </div>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-[#24334d] bg-[#162136] px-4 py-2 text-xs font-medium text-slate-100 transition-colors hover:border-sky-400/50 hover:text-sky-200 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
            {retrying ? 'Checking...' : 'Retry Connection'}
          </button>
        )}
      </div>
    </div>
  );
}
