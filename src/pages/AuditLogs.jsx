import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Search,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import DatabaseBanner from '../components/DatabaseBanner.jsx';
import Layout from '../components/Layout.jsx';
import {
  AUDIT_EVENT_LABELS,
  formatDateTime,
  getApiErrorInfo,
  invoiceApi,
} from '../services/api.js';

export default function AuditLogs() {
  const [health, setHealth] = useState(null);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1, limit: 25 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [eventType, setEventType] = useState('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 260);
    return () => clearTimeout(t);
  }, [search]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const healthRes = await invoiceApi.getHealth();
      setHealth(healthRes);
      if (!healthRes?.database?.connected) {
        setItems([]);
        setLoading(false);
        return;
      }

      const res = await invoiceApi.getAuditLogs({
        page,
        limit: 25,
        ...(eventType !== 'all' ? { eventType } : {}),
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
      });
      setItems(res.items || []);
      setPagination(res.pagination || { page: 1, total: 0, totalPages: 1, limit: 25 });
    } catch (err) {
      setError(getApiErrorInfo(err).message);
    } finally {
      setLoading(false);
    }
  }, [page, eventType, debouncedSearch]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const dbDisconnected = health && !health.database?.connected;

  return (
    <Layout
      title="Audit Logs"
      subtitle="Chronological record of uploads, AI extractions, manual edits, validation runs, duplicate alerts, and approval decisions"
    >
      {dbDisconnected && (
        <DatabaseBanner
          database={health.database}
          onRetry={async () => {
            await invoiceApi.reconnectDb().catch(() => {});
            await loadLogs();
          }}
        />
      )}

      <div className="mb-5 flex flex-col gap-3 rounded-xl border border-[#1e2b42] bg-[#0f1726] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search event summary, actor, vendor, or invoice..."
            className="w-full rounded-lg border border-[#24334d] bg-[#080d16] pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <select
          value={eventType}
          onChange={(e) => {
            setEventType(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by event type"
          className="rounded-lg border border-[#24334d] bg-[#080d16] px-3 py-2 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
        >
          <option value="all">All event types</option>
          {Object.entries(AUDIT_EVENT_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {error && !dbDisconnected && (
        <div className="mb-5 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-[#1e2b42] bg-[#0f1726]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#1e2b42] text-xs font-medium text-slate-400">
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-5 py-3">Event</th>
                <th className="px-5 py-3">Invoice</th>
                <th className="px-5 py-3">Actor</th>
                <th className="px-5 py-3">Summary</th>
                <th className="px-5 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e2b42]">
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={6} className="px-5 py-3.5">
                      <div className="h-4 w-full animate-pulse rounded bg-[#182338]" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-xs text-slate-500">
                    {dbDisconnected
                      ? 'Connect MySQL to inspect the audit log.'
                      : 'No audit log entries match the current filters.'}
                  </td>
                </tr>
              ) : (
                items.map((log) => {
                  const isExpanded = expandedId === log.id;
                  return (
                    <Fragment key={log.id}>
                      <tr className="transition-colors hover:bg-[#141f33]">
                        <td className="px-5 py-3 font-mono-num text-xs text-slate-400 whitespace-nowrap">
                          {formatDateTime(log.created_at)}
                        </td>
                        <td className="px-5 py-3 text-xs font-medium text-sky-300 whitespace-nowrap">
                          {AUDIT_EVENT_LABELS[log.event_type] || log.event_type}
                        </td>
                        <td className="px-5 py-3 text-xs whitespace-nowrap">
                          {log.invoice_id ? (
                            <Link
                              to={`/invoices/${log.invoice_id}`}
                              className="font-mono-num text-slate-200 hover:text-sky-300"
                            >
                              {log.invoice_number || `#${log.invoice_id}`}
                            </Link>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-300 whitespace-nowrap">
                          {log.actor}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-300 max-w-[440px]">
                          {log.summary}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {log.details ? (
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : log.id)}
                              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-sky-300 whitespace-nowrap"
                            >
                              {isExpanded ? (
                                <>
                                  Hide
                                  <ChevronUp className="h-3.5 w-3.5" />
                                </>
                              ) : (
                                <>
                                  View
                                  <ChevronDown className="h-3.5 w-3.5" />
                                </>
                              )}
                            </button>
                          ) : (
                            <span className="text-xs text-slate-600">—</span>
                          )}
                        </td>
                      </tr>
                      {isExpanded && log.details && (
                        <tr className="bg-[#0a101c]">
                          <td colSpan={6} className="px-5 py-3">
                            <pre className="overflow-x-auto rounded-lg border border-[#1e2b42] bg-[#070b13] p-3 font-mono text-[11px] text-slate-300">
                              {JSON.stringify(log.details, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1e2b42] px-5 py-3 text-xs text-slate-400">
          <div className="font-mono-num">
            {pagination.total > 0
              ? `Showing ${(pagination.page - 1) * pagination.limit + 1}–${Math.min(
                  pagination.page * pagination.limit,
                  pagination.total
                )} of ${pagination.total}`
              : '0 events'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={pagination.page <= 1 || loading}
              className="inline-flex items-center gap-1 rounded-lg border border-[#24334d] px-3 py-1.5 text-xs text-slate-300 hover:bg-[#162136] disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Previous
            </button>
            <span className="font-mono-num px-2 text-slate-300">
              {pagination.page} / {pagination.totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              disabled={pagination.page >= pagination.totalPages || loading}
              className="inline-flex items-center gap-1 rounded-lg border border-[#24334d] px-3 py-1.5 text-xs text-slate-300 hover:bg-[#162136] disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </Layout>
  );
}
