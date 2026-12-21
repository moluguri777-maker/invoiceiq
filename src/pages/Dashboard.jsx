import {
  ArrowRight,
  CopyCheck,
  FileWarning,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import DatabaseBanner from '../components/DatabaseBanner.jsx';
import Layout from '../components/Layout.jsx';
import { DuplicateStatus, ValidationStatus, WorkflowStatus } from '../components/StatusText.jsx';
import {
  formatCurrency,
  formatDate,
  getApiErrorInfo,
  invoiceApi,
  STATUS_LABELS,
} from '../services/api.js';

const STATUS_CHART_COLORS = {
  approved: '#34d399',
  pending_verification: '#fbbf24',
  manual_review: '#f59e0b',
  flagged: '#f87171',
  extraction_failed: '#ef4444',
  rejected: '#94a3b8',
  uploaded: '#38bdf8',
  extracting: '#7dd3fc',
};

function MetricTile({ label, value, subtext, accent = 'default', loading }) {
  const valueTone =
    accent === 'emerald'
      ? 'text-emerald-400'
      : accent === 'amber'
      ? 'text-amber-300'
      : accent === 'rose'
      ? 'text-rose-400'
      : accent === 'sky'
      ? 'text-sky-300'
      : 'text-slate-100';

  return (
    <div className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-4 sm:p-5">
      <div className="text-xs font-medium text-slate-400">{label}</div>
      {loading ? (
        <div className="mt-3 h-7 w-20 animate-pulse rounded bg-[#1a263b]" />
      ) : (
        <div className={`mt-2 font-mono-num text-2xl font-semibold tracking-tight ${valueTone}`}>
          {value}
        </div>
      )}
      {subtext && <div className="mt-1.5 text-xs text-slate-500">{subtext}</div>}
    </div>
  );
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-[#24334d] bg-[#0c1320] px-3 py-2 text-xs shadow-xl">
      {label && <div className="mb-1 font-medium text-slate-200">{label}</div>}
      {payload.map((entry) => (
        <div key={entry.dataKey || entry.name} className="flex items-center justify-between gap-4 py-0.5">
          <span className="text-slate-400">{entry.name}</span>
          <span className="font-mono-num font-medium text-slate-100">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const [health, setHealth] = useState(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retrying, setRetrying] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const healthRes = await invoiceApi.getHealth();
      setHealth(healthRes);

      if (!healthRes?.database?.connected) {
        setStats(null);
        setLoading(false);
        return;
      }

      const statsRes = await invoiceApi.getDashboardStats();
      setStats(statsRes);
    } catch (err) {
      const info = getApiErrorInfo(err);
      setError(info.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRetryDb = async () => {
    setRetrying(true);
    try {
      await invoiceApi.reconnectDb();
    } catch {
      // loadData below displays live connection status
    } finally {
      setRetrying(false);
      await loadData();
    }
  };

  const summary = stats?.summary;
  const currency = summary?.primaryCurrency || 'GBP';
  const dbDisconnected = health && !health.database?.connected;

  const statusData = (stats?.statusDistribution || []).map((item) => ({
    name: STATUS_LABELS[item.status] || item.status,
    value: item.count,
    status: item.status,
    color: STATUS_CHART_COLORS[item.status] || '#64748b',
  }));

  return (
    <Layout
      title="Dashboard"
      subtitle="Live supplier invoice processing, validation exceptions, and duplicate risk summary"
    >
      {dbDisconnected && (
        <DatabaseBanner
          database={health.database}
          onRetry={handleRetryDb}
          retrying={retrying}
        />
      )}

      {error && !dbDisconnected && (
        <div className="mb-6 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Primary KPI metrics strip */}
      <section className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-7">
        <MetricTile
          label="Total Processed"
          value={summary ? summary.totalInvoices : '—'}
          loading={loading}
          accent="sky"
        />
        <MetricTile
          label="Pending Verification"
          value={summary ? summary.pendingVerification : '—'}
          loading={loading}
          accent="amber"
        />
        <MetricTile
          label="Approved"
          value={summary ? summary.approvedInvoices : '—'}
          loading={loading}
          accent="emerald"
        />
        <MetricTile
          label="Rejected"
          value={summary ? summary.rejectedInvoices : '—'}
          loading={loading}
        />
        <MetricTile
          label="Flagged"
          value={summary ? summary.flaggedInvoices : '—'}
          loading={loading}
          accent="rose"
        />
        <MetricTile
          label="Duplicates Detected"
          value={summary ? summary.duplicatesDetected : '—'}
          loading={loading}
          accent="rose"
        />
        <div className="col-span-2 md:col-span-2 xl:col-span-1 rounded-xl border border-[#1e2b42] bg-[#0f1726] p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-400">Total Value</div>
          {loading ? (
            <div className="mt-3 h-7 w-24 animate-pulse rounded bg-[#1a263b]" />
          ) : (
            <div className="mt-2 font-mono-num text-xl font-semibold tracking-tight text-slate-100 truncate">
              {summary ? formatCurrency(summary.totalInvoiceValue, currency) : '—'}
            </div>
          )}
          <div className="mt-1.5 text-xs text-slate-500">
            {summary?.currencyBreakdown?.length > 1
              ? `Across ${summary.currencyBreakdown.length} currencies`
              : 'Excludes rejected'}
          </div>
        </div>
      </section>

      {/* Analytics Row */}
      <section className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-8 rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Processing Activity</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Invoices uploaded, approved, and flagged over the last 14 days
              </p>
            </div>
            <Link
              to="/upload"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              New Upload
            </Link>
          </div>

          <div className="mt-5 h-[260px] w-full">
            {loading ? (
              <div className="h-full w-full animate-pulse rounded-lg bg-[#152035]" />
            ) : !stats || stats.processingActivity.every((d) => d.uploaded === 0) ? (
              <div className="flex h-full flex-col items-center justify-center rounded-lg border border-dashed border-[#24334d] text-center px-6">
                <p className="text-sm font-medium text-slate-300">No processing activity yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  {dbDisconnected
                    ? 'Connect MySQL to start recording live invoice processing activity.'
                    : 'Upload your first supplier invoice to populate the 14-day activity chart.'}
                </p>
                {!dbDisconnected && (
                  <Link
                    to="/upload"
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-300"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload First Invoice
                  </Link>
                )}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.processingActivity} barGap={2}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e2b42" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#94a3b8', fontSize: 11 }}
                    axisLine={{ stroke: '#1e2b42' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#94a3b8', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={32}
                  />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: '#162136', opacity: 0.6 }} />
                  <Bar dataKey="uploaded" name="Uploaded" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="approved" name="Approved" fill="#34d399" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="flagged" name="Flagged" fill="#f87171" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="xl:col-span-4 rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5 flex flex-col">
          <h2 className="text-sm font-semibold text-slate-100">Status Distribution</h2>
          <p className="mt-0.5 text-xs text-slate-400">Breakdown of current invoice queue</p>

          <div className="mt-4 flex-1 min-h-[220px] flex flex-col justify-center">
            {loading ? (
              <div className="mx-auto h-40 w-40 animate-pulse rounded-full bg-[#152035]" />
            ) : statusData.length === 0 ? (
              <div className="flex h-[220px] items-center justify-center rounded-lg border border-dashed border-[#24334d] text-xs text-slate-500 px-4 text-center">
                Status breakdown appears once invoices exist in MySQL.
              </div>
            ) : (
              <>
                <div className="h-[180px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={76}
                        paddingAngle={2}
                        stroke="none"
                      >
                        {statusData.map((entry) => (
                          <Cell key={entry.status} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<ChartTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-3 space-y-2 border-t border-[#1e2b42] pt-3">
                  {statusData.map((entry) => (
                    <div key={entry.status} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 text-slate-300">
                        <span
                          className="h-2.5 w-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: entry.color }}
                        />
                        {entry.name}
                      </span>
                      <span className="font-mono-num font-medium text-slate-100">{entry.value}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Exceptions Row: Validation Failures & Duplicate Warnings */}
      <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <FileWarning className="h-4 w-4 text-rose-400" />
              <h2 className="text-sm font-semibold text-slate-100">Recent Validation Failures</h2>
            </div>
            <Link
              to="/flagged"
              className="text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
            >
              View Flagged
            </Link>
          </div>

          <div className="mt-4 divide-y divide-[#1e2b42]">
            {!stats || stats.recentValidationFailures.length === 0 ? (
              <p className="py-6 text-xs text-slate-500">
                {dbDisconnected
                  ? 'Database connection required to query validation failures.'
                  : 'No deterministic validation failures recorded.'}
              </p>
            ) : (
              stats.recentValidationFailures.map((item) => (
                <Link
                  key={item.id}
                  to={`/invoices/${item.invoice_id}`}
                  className="block py-3 transition-colors hover:bg-[#142034] -mx-2 px-2 rounded-lg"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-100 truncate">
                      {item.vendor_name || 'Unknown Vendor'}
                    </span>
                    <span className="font-mono-num text-xs text-slate-400 shrink-0">
                      {item.invoice_number || `#${item.invoice_id}`}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-medium text-rose-300">
                    {item.validation_name}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400 line-clamp-2">{item.explanation}</p>
                </Link>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <CopyCheck className="h-4 w-4 text-amber-300" />
              <h2 className="text-sm font-semibold text-slate-100">Recent Duplicate Warnings</h2>
            </div>
            <Link
              to="/flagged"
              className="text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
            >
              Review Queue
            </Link>
          </div>

          <div className="mt-4 divide-y divide-[#1e2b42]">
            {!stats || stats.recentDuplicateWarnings.length === 0 ? (
              <p className="py-6 text-xs text-slate-500">
                {dbDisconnected
                  ? 'Database connection required to query duplicate warnings.'
                  : 'No exact or potential duplicate warnings detected.'}
              </p>
            ) : (
              stats.recentDuplicateWarnings.map((item) => (
                <Link
                  key={item.id}
                  to={`/invoices/${item.id}`}
                  className="block py-3 transition-colors hover:bg-[#142034] -mx-2 px-2 rounded-lg"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-100 truncate">
                      {item.vendor_name || 'Unknown Vendor'}
                    </span>
                    <DuplicateStatus status={item.duplicate_status} />
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono-num">{item.invoice_number || `#${item.id}`}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">
                      {formatCurrency(item.grand_total, item.currency || currency)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{item.matches.length} match(es)</span>
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Recent Invoices Table */}
      <section className="mt-6 rounded-xl border border-[#1e2b42] bg-[#0f1726]">
        <div className="flex items-center justify-between gap-4 border-b border-[#1e2b42] px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-100">Recent Invoices</h2>
          <Link
            to="/invoices"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
          >
            All Invoices
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#1e2b42] text-xs font-medium text-slate-400">
                <th className="px-5 py-3">Invoice</th>
                <th className="px-5 py-3">Vendor</th>
                <th className="px-5 py-3">Invoice Date</th>
                <th className="px-5 py-3 text-right">Amount</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Validation</th>
                <th className="px-5 py-3">Duplicate Check</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e2b42]">
              {loading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={8} className="px-5 py-3.5">
                      <div className="h-4 w-full animate-pulse rounded bg-[#182338]" />
                    </td>
                  </tr>
                ))
              ) : !stats || stats.recentInvoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-xs text-slate-500">
                    {dbDisconnected
                      ? 'Connect MySQL to view and manage uploaded supplier invoices.'
                      : 'No invoices uploaded yet. Use Upload Invoice to process your first document.'}
                  </td>
                </tr>
              ) : (
                stats.recentInvoices.map((inv) => (
                  <tr key={inv.id} className="transition-colors hover:bg-[#141f33]">
                    <td className="px-5 py-3 font-mono-num text-xs text-slate-100 whitespace-nowrap">
                      {inv.invoice_number || `#${inv.id}`}
                    </td>
                    <td className="px-5 py-3 text-slate-200 max-w-[220px] truncate">
                      {inv.vendor_name || inv.original_filename}
                    </td>
                    <td className="px-5 py-3 font-mono-num text-xs text-slate-400 whitespace-nowrap">
                      {formatDate(inv.invoice_date)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono-num text-xs text-slate-100 whitespace-nowrap">
                      {formatCurrency(inv.grand_total, inv.currency || currency)}
                    </td>
                    <td className="px-5 py-3">
                      <WorkflowStatus status={inv.status} />
                    </td>
                    <td className="px-5 py-3">
                      <ValidationStatus status={inv.validation_status} />
                    </td>
                    <td className="px-5 py-3">
                      <DuplicateStatus status={inv.duplicate_status} />
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Link
                        to={`/invoices/${inv.id}`}
                        className="text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
                      >
                        Review
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </Layout>
  );
}
