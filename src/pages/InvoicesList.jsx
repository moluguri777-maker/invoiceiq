import {
  ChevronLeft,
  ChevronRight,
  Search,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import DatabaseBanner from '../components/DatabaseBanner.jsx';
import Layout from '../components/Layout.jsx';
import {
  DuplicateStatus,
  ValidationStatus,
  WorkflowStatus,
} from '../components/StatusText.jsx';
import {
  formatCurrency,
  formatDate,
  getApiErrorInfo,
  invoiceApi,
} from '../services/api.js';

export default function InvoicesList({ mode = 'all' }) {
  const pageTitle =
    mode === 'pending'
      ? 'Pending Verification'
      : mode === 'flagged'
      ? 'Flagged Invoices'
      : 'All Invoices';

  const pageSubtitle =
    mode === 'pending'
      ? 'Invoices awaiting clerk verification and manual review'
      : mode === 'flagged'
      ? 'Invoices with failed validation checks, extraction errors, or duplicate warnings'
      : 'Search, filter, sort, and inspect all council supplier invoices';

  const [health, setHealth] = useState(null);
  const [items, setItems] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1, limit: 15 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [vendorFilter, setVendorFilter] = useState('all');
  const [validationFilter, setValidationFilter] = useState('all');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 260);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
    setStatusFilter('all');
    setValidationFilter('all');
  }, [mode]);

  const fetchList = useCallback(async () => {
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

      const params = {
        page,
        limit: 15,
        sortBy,
        sortDir,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(vendorFilter !== 'all' ? { vendor: vendorFilter } : {}),
        ...(validationFilter !== 'all' ? { validationStatus: validationFilter } : {}),
      };

      if (mode === 'pending') {
        params.status = statusFilter === 'all' ? 'pending_group' : statusFilter;
      } else if (mode === 'flagged') {
        params.flaggedOnly = 'true';
        if (statusFilter !== 'all') params.status = statusFilter;
      } else if (statusFilter !== 'all') {
        params.status = statusFilter;
      }

      const [listRes, vendorsRes] = await Promise.all([
        invoiceApi.getInvoices(params),
        invoiceApi.getVendors(),
      ]);

      setItems(listRes.items || []);
      setPagination(listRes.pagination || { page: 1, total: 0, totalPages: 1, limit: 15 });
      setVendors(vendorsRes.vendors || []);
    } catch (err) {
      setError(getApiErrorInfo(err).message);
    } finally {
      setLoading(false);
    }
  }, [mode, page, sortBy, sortDir, debouncedSearch, statusFilter, vendorFilter, validationFilter]);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  const dbDisconnected = health && !health.database?.connected;

  return (
    <Layout title={pageTitle} subtitle={pageSubtitle}>
      {dbDisconnected && (
        <DatabaseBanner
          database={health.database}
          onRetry={async () => {
            await invoiceApi.reconnectDb().catch(() => {});
            await fetchList();
          }}
        />
      )}

      {/* Filter Toolbar */}
      <div className="mb-5 flex flex-col gap-3 rounded-xl border border-[#1e2b42] bg-[#0f1726] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor, invoice number, or PO..."
            className="w-full rounded-lg border border-[#24334d] bg-[#080d16] pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {mode === 'all' && (
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by status"
              className="rounded-lg border border-[#24334d] bg-[#080d16] px-3 py-2 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
            >
              <option value="all">All statuses</option>
              <option value="pending_verification">Pending Verification</option>
              <option value="manual_review">Manual Review</option>
              <option value="flagged">Flagged</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="extraction_failed">Extraction Failed</option>
            </select>
          )}

          <select
            value={vendorFilter}
            onChange={(e) => {
              setVendorFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by vendor"
            className="rounded-lg border border-[#24334d] bg-[#080d16] px-3 py-2 text-xs text-slate-200 focus:border-sky-400 focus:outline-none max-w-[190px]"
          >
            <option value="all">All vendors</option>
            {vendors.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>

          <select
            value={validationFilter}
            onChange={(e) => {
              setValidationFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by validation status"
            className="rounded-lg border border-[#24334d] bg-[#080d16] px-3 py-2 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
          >
            <option value="all">All validation</option>
            <option value="passed">Passed</option>
            <option value="warning">Warnings</option>
            <option value="failed">Failed</option>
          </select>

          <select
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [field, dir] = e.target.value.split(':');
              setSortBy(field);
              setSortDir(dir);
              setPage(1);
            }}
            aria-label="Sort invoices"
            className="rounded-lg border border-[#24334d] bg-[#080d16] px-3 py-2 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
          >
            <option value="created_at:desc">Upload date (Newest)</option>
            <option value="created_at:asc">Upload date (Oldest)</option>
            <option value="invoice_date:desc">Invoice date (Newest)</option>
            <option value="invoice_date:asc">Invoice date (Oldest)</option>
            <option value="grand_total:desc">Amount (High to low)</option>
            <option value="grand_total:asc">Amount (Low to high)</option>
          </select>
        </div>
      </div>

      {error && !dbDisconnected && (
        <div className="mb-5 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Data Table */}
      <div className="overflow-hidden rounded-xl border border-[#1e2b42] bg-[#0f1726]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#1e2b42] text-xs font-medium text-slate-400">
                <th className="px-5 py-3">Invoice Number</th>
                <th className="px-5 py-3">Vendor</th>
                <th className="px-5 py-3">Invoice Date</th>
                <th className="px-5 py-3">Due Date</th>
                <th className="px-5 py-3 text-right">Total Amount</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Validation</th>
                <th className="px-5 py-3">Duplicates</th>
                <th className="px-5 py-3">Uploaded</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e2b42]">
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={10} className="px-5 py-3.5">
                      <div className="h-4 w-full animate-pulse rounded bg-[#182338]" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-5 py-14 text-center">
                    <p className="text-sm font-medium text-slate-300">
                      {dbDisconnected
                        ? 'MySQL database is not connected'
                        : 'No matching invoices found'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {dbDisconnected
                        ? 'Configure your MySQL environment variables to query stored invoices.'
                        : mode === 'all'
                        ? 'Upload an invoice or adjust your search and filter criteria.'
                        : 'No invoices currently require attention in this queue.'}
                    </p>
                    {!dbDisconnected && mode === 'all' && (
                      <Link
                        to="/upload"
                        className="mt-4 inline-flex items-center gap-2 rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-300"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Upload Invoice
                      </Link>
                    )}
                  </td>
                </tr>
              ) : (
                items.map((inv) => (
                  <tr key={inv.id} className="transition-colors hover:bg-[#141f33]">
                    <td className="px-5 py-3 font-mono-num text-xs text-slate-100 whitespace-nowrap">
                      {inv.invoice_number || `#${inv.id}`}
                    </td>
                    <td className="px-5 py-3 text-slate-200 max-w-[200px] truncate" title={inv.vendor_name || inv.original_filename}>
                      {inv.vendor_name || inv.original_filename}
                    </td>
                    <td className="px-5 py-3 font-mono-num text-xs text-slate-400 whitespace-nowrap">
                      {formatDate(inv.invoice_date)}
                    </td>
                    <td className="px-5 py-3 font-mono-num text-xs text-slate-400 whitespace-nowrap">
                      {formatDate(inv.due_date)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono-num text-xs text-slate-100 whitespace-nowrap">
                      {formatCurrency(inv.grand_total, inv.currency || 'GBP')}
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
                    <td className="px-5 py-3 font-mono-num text-xs text-slate-400 whitespace-nowrap">
                      {formatDate(inv.created_at)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Link
                        to={`/invoices/${inv.id}`}
                        className="text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1e2b42] px-5 py-3 text-xs text-slate-400">
          <div className="font-mono-num">
            {pagination.total > 0
              ? `Showing ${(pagination.page - 1) * pagination.limit + 1}–${Math.min(
                  pagination.page * pagination.limit,
                  pagination.total
                )} of ${pagination.total}`
              : '0 invoices'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={pagination.page <= 1 || loading}
              className="inline-flex items-center gap-1 rounded-lg border border-[#24334d] px-3 py-1.5 text-xs text-slate-300 transition-colors hover:bg-[#162136] disabled:opacity-40"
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
              className="inline-flex items-center gap-1 rounded-lg border border-[#24334d] px-3 py-1.5 text-xs text-slate-300 transition-colors hover:bg-[#162136] disabled:opacity-40"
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
