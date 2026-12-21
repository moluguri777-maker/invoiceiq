import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import ConfirmModal from '../components/ConfirmModal.jsx';
import DatabaseBanner from '../components/DatabaseBanner.jsx';
import DocumentPreview from '../components/DocumentPreview.jsx';
import Layout from '../components/Layout.jsx';
import {
  DuplicateStatus,
  ValidationStatus,
  WorkflowStatus,
} from '../components/StatusText.jsx';
import {
  AUDIT_EVENT_LABELS,
  formatCurrency,
  formatDate,
  formatDateTime,
  getApiErrorInfo,
  invoiceApi,
} from '../services/api.js';

function inputStateClass({ isMissing, isUncertain, isFailed }) {
  if (isFailed) {
    return 'border-rose-400/60 bg-rose-500/6 focus:border-rose-400';
  }
  if (isUncertain) {
    return 'border-amber-400/60 bg-amber-500/6 focus:border-amber-400';
  }
  if (isMissing) {
    return 'border-amber-400/45 bg-[#080d16] focus:border-sky-400';
  }
  return 'border-[#24334d] bg-[#080d16] focus:border-sky-400';
}

function toInputVal(v) {
  return v === null || v === undefined ? '' : String(v);
}

function formFromInvoice(inv) {
  return {
    vendor_name: toInputVal(inv.vendor_name),
    vendor_address: toInputVal(inv.vendor_address),
    vendor_email: toInputVal(inv.vendor_email),
    vendor_phone: toInputVal(inv.vendor_phone),
    invoice_number: toInputVal(inv.invoice_number),
    invoice_date: toInputVal(inv.invoice_date ? String(inv.invoice_date).slice(0, 10) : ''),
    due_date: toInputVal(inv.due_date ? String(inv.due_date).slice(0, 10) : ''),
    purchase_order_number: toInputVal(inv.purchase_order_number),
    currency: toInputVal(inv.currency),
    subtotal: toInputVal(inv.subtotal),
    total_tax: toInputVal(inv.total_tax),
    discount: toInputVal(inv.discount),
    grand_total: toInputVal(inv.grand_total),
    amount_due: toInputVal(inv.amount_due),
    review_notes: toInputVal(inv.review_notes),
    line_items: (inv.line_items || []).map((item) => ({
      description: toInputVal(item.description),
      quantity: toInputVal(item.quantity),
      unit_price: toInputVal(item.unit_price),
      tax_rate: toInputVal(item.tax_rate),
      tax_amount: toInputVal(item.tax_amount),
      line_total: toInputVal(item.line_total),
      is_uncertain: Boolean(item.is_uncertain),
      uncertainty_note: toInputVal(item.uncertainty_note),
    })),
  };
}

export default function InvoiceReview() {
  const { id } = useParams();
  const [health, setHealth] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const [form, setForm] = useState(null);
  const [dirty, setDirty] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const [actor, setActor] = useState('Accounts Clerk');
  const [warningsAck, setWarningsAck] = useState(false);
  const [dupReviewed, setDupReviewed] = useState(false);

  const [modalMode, setModalMode] = useState(null); // 'approve' | 'reject' | 'manual'
  const [rejectReason, setRejectReason] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [approveNote, setApproveNote] = useState('');

  const applyInvoice = useCallback((inv) => {
    setInvoice(inv);
    setForm(formFromInvoice(inv));
    setWarningsAck(Boolean(inv.warnings_acknowledged));
    setDupReviewed(Boolean(inv.duplicate_reviewed));
    setApproveNote(inv.review_notes || '');
    setDirty(false);
  }, []);

  const loadInvoice = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const healthRes = await invoiceApi.getHealth();
      setHealth(healthRes);
      if (!healthRes?.database?.connected) {
        setLoading(false);
        return;
      }
      const res = await invoiceApi.getInvoiceById(id);
      applyInvoice(res.invoice);
    } catch (err) {
      setError(getApiErrorInfo(err).message);
    } finally {
      setLoading(false);
    }
  }, [id, applyInvoice]);

  useEffect(() => {
    loadInvoice();
  }, [loadInvoice]);

  const uncertainMap = useMemo(() => {
    const map = {};
    for (const entry of invoice?.uncertain_fields || []) {
      if (entry?.field) map[entry.field] = entry;
    }
    return map;
  }, [invoice]);

  const evidenceMap = invoice?.evidence || {};

  const validationResults = invoice?.validation_results || [];
  const failedChecks = validationResults.filter((r) => r.status === 'FAILED');
  const warningChecks = validationResults.filter((r) => r.status === 'WARNING');
  const duplicateMatches = invoice?.duplicate_matches || [];
  const hasApprovedDuplicate = duplicateMatches.some((m) => m.existing_status === 'approved' && (m.match_type === 'EXACT_DUPLICATE' || m.match_type === 'EXACT_FILE_HASH'));

  const isLocked = invoice?.status === 'approved';
  const failedCheckKeys = new Set(failedChecks.map((c) => c.check_key));

  const setField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
    setNotice(null);
  };

  const updateLineItem = (index, key, value) => {
    setForm((prev) => {
      const next = [...prev.line_items];
      next[index] = { ...next[index], [key]: value };
      return { ...prev, line_items: next };
    });
    setDirty(true);
    setNotice(null);
  };

  const addLineItem = () => {
    setForm((prev) => ({
      ...prev,
      line_items: [
        ...prev.line_items,
        {
          description: '',
          quantity: '',
          unit_price: '',
          tax_rate: '',
          tax_amount: '',
          line_total: '',
          is_uncertain: false,
          uncertainty_note: '',
        },
      ],
    }));
    setDirty(true);
  };

  const removeLineItem = (index) => {
    setForm((prev) => ({
      ...prev,
      line_items: prev.line_items.filter((_, idx) => idx !== index),
    }));
    setDirty(true);
  };

  const handleSave = async () => {
    if (!form || saving || isLocked) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invoiceApi.updateInvoice(id, {
        ...form,
        actor: actor.trim() || 'Accounts Clerk',
        warnings_acknowledged: warningsAck,
        duplicate_reviewed: dupReviewed,
      });
      applyInvoice(res.invoice);
      setNotice('Changes saved, financial validation refreshed, and duplicate checks updated.');
    } catch (err) {
      setError(getApiErrorInfo(err).message);
    } finally {
      setSaving(false);
    }
  };

  const handleReextract = async () => {
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invoiceApi.reextractInvoice(id, actor.trim() || 'Accounts Clerk');
      applyInvoice(res.invoice);
      setNotice('Gemini AI extraction completed and validation refreshed.');
    } catch (err) {
      setError(getApiErrorInfo(err).message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRevalidate = async () => {
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invoiceApi.revalidateInvoice(id, actor.trim() || 'Accounts Clerk');
      applyInvoice(res.invoice);
      setNotice('Deterministic financial validation completed.');
    } catch (err) {
      setError(getApiErrorInfo(err).message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRecheckDuplicates = async () => {
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invoiceApi.recheckDuplicates(id, actor.trim() || 'Accounts Clerk');
      applyInvoice(res.invoice);
      setNotice('MySQL duplicate detection scan completed.');
    } catch (err) {
      setError(getApiErrorInfo(err).message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmApprove = async () => {
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invoiceApi.approveInvoice(id, {
        actor: actor.trim() || 'Accounts Clerk',
        warningsAcknowledged: warningsAck,
        duplicateReviewed: dupReviewed,
        reviewNotes: approveNote.trim(),
      });
      applyInvoice(res.invoice);
      setModalMode(null);
      setNotice('Invoice approved for payment and locked in the audit trail.');
    } catch (err) {
      setError(getApiErrorInfo(err).message);
      setModalMode(null);
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectReason.trim()) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invoiceApi.rejectInvoice(id, {
        actor: actor.trim() || 'Accounts Clerk',
        reason: rejectReason.trim(),
      });
      applyInvoice(res.invoice);
      setModalMode(null);
      setRejectReason('');
      setNotice('Invoice rejected and recorded in the audit log.');
    } catch (err) {
      setError(getApiErrorInfo(err).message);
      setModalMode(null);
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmManualReview = async () => {
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invoiceApi.markManualReview(id, {
        actor: actor.trim() || 'Accounts Clerk',
        note: manualNote.trim(),
      });
      applyInvoice(res.invoice);
      setModalMode(null);
      setManualNote('');
      setNotice('Invoice marked for manual review.');
    } catch (err) {
      setError(getApiErrorInfo(err).message);
      setModalMode(null);
    } finally {
      setActionBusy(false);
    }
  };

  const approvalBlockers = [];
  if (dirty) approvalBlockers.push('Save your unsaved edits before approving.');
  if (failedChecks.length > 0) {
    approvalBlockers.push(`${failedChecks.length} critical validation failure(s) remain unresolved.`);
  }
  if (hasApprovedDuplicate) {
    approvalBlockers.push('An identical invoice is already approved for payment.');
  }
  if (duplicateMatches.length > 0 && !dupReviewed) {
    approvalBlockers.push('Confirm that you have reviewed the duplicate warning(s).');
  }
  if (warningChecks.length > 0 && !warningsAck) {
    approvalBlockers.push('Acknowledge all validation warning(s) before approval.');
  }

  const headerActions = (
    <div className="flex items-center gap-2">
      <Link
        to="/invoices"
        className="inline-flex items-center gap-1.5 rounded-lg border border-[#24334d] bg-[#0f1726] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-[#162136] hover:text-slate-100 whitespace-nowrap"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back
      </Link>
      {invoice && !isLocked && (
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || !dirty}
          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300 disabled:opacity-45 whitespace-nowrap"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      )}
    </div>
  );

  if (loading) {
    return (
      <Layout title="Invoice Review" subtitle="Loading invoice record..." actions={headerActions}>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <div className="xl:col-span-5 h-[560px] animate-pulse rounded-xl bg-[#0f1726]" />
          <div className="xl:col-span-7 h-[560px] animate-pulse rounded-xl bg-[#0f1726]" />
        </div>
      </Layout>
    );
  }

  if (health && !health.database?.connected) {
    return (
      <Layout title="Invoice Review" actions={headerActions}>
        <DatabaseBanner database={health.database} onRetry={loadInvoice} />
      </Layout>
    );
  }

  if (!invoice || !form) {
    return (
      <Layout title="Invoice Review" actions={headerActions}>
        <div className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-10 text-center">
          <p className="text-sm font-medium text-slate-200">{error || 'Invoice not found.'}</p>
          <Link
            to="/invoices"
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950"
          >
            Return to Invoices
          </Link>
        </div>
      </Layout>
    );
  }

  const currency = form.currency || invoice.currency || 'GBP';

  return (
    <Layout
      title={invoice.invoice_number ? `Invoice ${invoice.invoice_number}` : `Invoice #${invoice.id}`}
      subtitle={`${invoice.vendor_name || invoice.original_filename} · Uploaded ${formatDateTime(invoice.created_at)}`}
      actions={headerActions}
    >
      {/* Status summary bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#1e2b42] bg-[#0f1726] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500">Status</span>
            <WorkflowStatus status={invoice.status} />
          </div>
          <span className="text-slate-700 hidden sm:inline" aria-hidden="true">|</span>
          <div className="flex items-center gap-2">
            <span className="text-slate-500">Validation</span>
            <ValidationStatus status={invoice.validation_status} />
          </div>
          <span className="text-slate-700 hidden sm:inline" aria-hidden="true">|</span>
          <div className="flex items-center gap-2">
            <span className="text-slate-500">Duplicates</span>
            <DuplicateStatus status={invoice.duplicate_status} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isLocked && (
            <button
              type="button"
              onClick={handleReextract}
              disabled={actionBusy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#24334d] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#162136] hover:text-sky-200 disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Re-extract
            </button>
          )}
          <button
            type="button"
            onClick={handleRevalidate}
            disabled={actionBusy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24334d] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#162136] disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${actionBusy ? 'animate-spin' : ''}`} />
            Re-validate
          </button>
          <button
            type="button"
            onClick={handleRecheckDuplicates}
            disabled={actionBusy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24334d] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#162136] disabled:opacity-50 whitespace-nowrap"
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            Check Duplicates
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {invoice.extraction_error && (
        <div className="mb-5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <span className="font-semibold text-rose-300">Extraction error:</span>{' '}
          {invoice.extraction_error}
        </div>
      )}

      {/* Main Two-Column Review Workspace */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
        {/* LEFT COLUMN: Original Document Preview */}
        <div className="xl:col-span-5 xl:sticky xl:top-20 xl:h-[calc(100vh-112px)]">
          <DocumentPreview
            documentUrl={invoiceApi.getDocumentUrl(invoice.id)}
            mimeType={invoice.file_mime_type}
            filename={invoice.original_filename}
            fileSize={invoice.file_size_bytes}
            documentType={invoice.document_type}
          />
        </div>

        {/* RIGHT COLUMN: Editable Data, Validation, Duplicates, Approvals */}
        <div className="xl:col-span-7 space-y-6">
          {/* Duplicate Detection Alert Block */}
          {duplicateMatches.length > 0 && (
            <section
              className={`rounded-xl border p-5 ${
                invoice.duplicate_status === 'exact_duplicate'
                  ? 'border-rose-400/40 bg-rose-500/8'
                  : 'border-amber-400/35 bg-amber-500/8'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ShieldAlert
                    className={`h-4.5 w-4.5 ${
                      invoice.duplicate_status === 'exact_duplicate'
                        ? 'text-rose-400'
                        : 'text-amber-300'
                    }`}
                  />
                  <h2 className="text-sm font-semibold text-slate-100">
                    {invoice.duplicate_status === 'exact_duplicate'
                      ? 'Critical: Exact Duplicate Detected'
                      : 'Potential Duplicate Warning'}
                  </h2>
                </div>
                <DuplicateStatus status={invoice.duplicate_status} />
              </div>

              <div className="mt-3 space-y-2.5">
                {duplicateMatches.map((m, idx) => (
                  <div
                    key={`${m.matched_invoice_id}-${idx}`}
                    className="rounded-lg border border-[#24334d] bg-[#0b1220] p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-medium text-slate-100">
                        {m.vendor_name || 'Unknown Vendor'} ·{' '}
                        <span className="font-mono-num">
                          {m.invoice_number || `Invoice #${m.matched_invoice_id}`}
                        </span>
                      </div>
                      <Link
                        to={`/invoices/${m.matched_invoice_id}`}
                        className="font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
                      >
                        Inspect #{m.matched_invoice_id}
                      </Link>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-slate-400">
                      <span className="font-mono-num">
                        {formatCurrency(m.grand_total, m.currency || currency)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Date: {formatDate(m.invoice_date)}</span>
                      <span aria-hidden="true">·</span>
                      <WorkflowStatus status={m.existing_status} />
                    </div>
                    <p className="mt-1.5 text-slate-300 leading-relaxed">{m.reason}</p>
                  </div>
                ))}
              </div>

              {!isLocked && !hasApprovedDuplicate && (
                <label className="mt-4 flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dupReviewed}
                    onChange={(e) => setDupReviewed(e.target.checked)}
                    className="mt-0.5 rounded border-[#354a6e] bg-[#080d16] text-sky-400 focus:ring-sky-400"
                  />
                  <span>
                    I have compared the matching invoice(s) above and verified whether this submission is distinct. A written review note is required before approving.
                  </span>
                </label>
              )}
            </section>
          )}

          {/* Uncertain Fields Alert Block */}
          {invoice.uncertain_fields?.length > 0 && (
            <section className="rounded-xl border border-amber-400/30 bg-[#0f1726] p-5">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-300" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Fields Flagged as Uncertain During Extraction
                </h2>
              </div>
              <div className="mt-3 divide-y divide-[#1e2b42]">
                {invoice.uncertain_fields.map((uf, idx) => (
                  <div key={`${uf.field}-${idx}`} className="py-2.5 text-xs">
                    <div className="font-mono font-medium text-amber-300">{uf.field}</div>
                    <p className="mt-0.5 text-slate-300">{uf.reason}</p>
                    {uf.supporting_text && (
                      <p className="mt-0.5 font-mono text-slate-500">
                        Source fragment: &ldquo;{uf.supporting_text}&rdquo;
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Vendor & Invoice Details Form */}
          <section className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
            <h2 className="text-sm font-semibold text-slate-100">Vendor &amp; Invoice Details</h2>
            {invoice.extraction_notes && (
              <p className="mt-1 text-xs text-slate-400">{invoice.extraction_notes}</p>
            )}

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FieldInput
                label="Vendor Name"
                value={form.vendor_name}
                onChange={(v) => setField('vendor_name', v)}
                disabled={isLocked}
                isMissing={!form.vendor_name.trim()}
                isUncertain={Boolean(uncertainMap.vendor_name)}
                isFailed={failedCheckKeys.has('vendor_name_exists')}
                evidence={evidenceMap.vendor_name}
                uncertainNote={uncertainMap.vendor_name?.reason}
              />
              <FieldInput
                label="Invoice Number"
                value={form.invoice_number}
                onChange={(v) => setField('invoice_number', v)}
                disabled={isLocked}
                mono
                isMissing={!form.invoice_number.trim()}
                isUncertain={Boolean(uncertainMap.invoice_number)}
                isFailed={failedCheckKeys.has('invoice_number_exists')}
                evidence={evidenceMap.invoice_number}
                uncertainNote={uncertainMap.invoice_number?.reason}
              />
              <FieldInput
                label="Invoice Date"
                type="date"
                value={form.invoice_date}
                onChange={(v) => setField('invoice_date', v)}
                disabled={isLocked}
                mono
                isMissing={!form.invoice_date}
                isUncertain={Boolean(uncertainMap.invoice_date)}
                isFailed={failedCheckKeys.has('invoice_date_valid') || failedCheckKeys.has('due_date_after_invoice_date')}
                evidence={evidenceMap.invoice_date}
                uncertainNote={uncertainMap.invoice_date?.reason}
              />
              <FieldInput
                label="Due Date"
                type="date"
                value={form.due_date}
                onChange={(v) => setField('due_date', v)}
                disabled={isLocked}
                mono
                isUncertain={Boolean(uncertainMap.due_date)}
                isFailed={failedCheckKeys.has('due_date_valid') || failedCheckKeys.has('due_date_after_invoice_date')}
                evidence={evidenceMap.due_date}
                uncertainNote={uncertainMap.due_date?.reason}
              />
              <FieldInput
                label="Purchase Order Number"
                value={form.purchase_order_number}
                onChange={(v) => setField('purchase_order_number', v)}
                disabled={isLocked}
                mono
                isUncertain={Boolean(uncertainMap.purchase_order_number)}
                evidence={evidenceMap.purchase_order_number}
              />
              <FieldInput
                label="Currency (ISO 4217)"
                value={form.currency}
                onChange={(v) => setField('currency', v.toUpperCase().slice(0, 3))}
                disabled={isLocked}
                mono
                placeholder="GBP"
                isMissing={!form.currency.trim()}
                isUncertain={Boolean(uncertainMap.currency)}
                evidence={evidenceMap.currency}
              />
              <FieldInput
                label="Vendor Email"
                type="email"
                value={form.vendor_email}
                onChange={(v) => setField('vendor_email', v)}
                disabled={isLocked}
                isUncertain={Boolean(uncertainMap.vendor_email)}
              />
              <FieldInput
                label="Vendor Phone"
                value={form.vendor_phone}
                onChange={(v) => setField('vendor_phone', v)}
                disabled={isLocked}
                mono
                isUncertain={Boolean(uncertainMap.vendor_phone)}
              />
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-300">Vendor Address</label>
                <textarea
                  rows={2}
                  value={form.vendor_address}
                  onChange={(e) => setField('vendor_address', e.target.value)}
                  disabled={isLocked}
                  className={`mt-1.5 w-full rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none disabled:opacity-65 ${inputStateClass(
                    { isUncertain: Boolean(uncertainMap.vendor_address) }
                  )}`}
                />
              </div>
            </div>
          </section>

          {/* Editable Line Items */}
          <section className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Line Items ({form.line_items.length})
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Edit printed values exactly as shown. Arithmetic validation runs deterministically on save.
                </p>
              </div>
              {!isLocked && (
                <button
                  type="button"
                  onClick={addLineItem}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#24334d] px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-[#162136] whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Row
                </button>
              )}
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#1e2b42] text-slate-400">
                    <th className="pb-2 pr-2 font-medium">Description</th>
                    <th className="pb-2 px-1.5 font-medium w-[78px] text-right">Qty</th>
                    <th className="pb-2 px-1.5 font-medium w-[96px] text-right">Unit Price</th>
                    <th className="pb-2 px-1.5 font-medium w-[72px] text-right">Tax %</th>
                    <th className="pb-2 px-1.5 font-medium w-[90px] text-right">Tax Amt</th>
                    <th className="pb-2 px-1.5 font-medium w-[102px] text-right">Line Total</th>
                    {!isLocked && <th className="pb-2 pl-2 w-[36px]" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e2b42]">
                  {form.line_items.length === 0 ? (
                    <tr>
                      <td colSpan={isLocked ? 6 : 7} className="py-6 text-center text-slate-500">
                        No line items recorded. Add a row to verify item-level arithmetic.
                      </td>
                    </tr>
                  ) : (
                    form.line_items.map((item, idx) => {
                      const q = Number(item.quantity);
                      const u = Number(item.unit_price);
                      const t = Number(item.line_total);
                      const rowMismatch =
                        item.quantity !== '' &&
                        item.unit_price !== '' &&
                        item.line_total !== '' &&
                        Number.isFinite(q) &&
                        Number.isFinite(u) &&
                        Number.isFinite(t) &&
                        Math.abs(Math.round(q * u * 100) - Math.round(t * 100)) > 2;

                      return (
                        <tr
                          key={idx}
                          className={
                            rowMismatch
                              ? 'bg-rose-500/5'
                              : item.is_uncertain
                              ? 'bg-amber-500/5'
                              : ''
                          }
                        >
                          <td className="py-2 pr-2">
                            <input
                              type="text"
                              value={item.description}
                              disabled={isLocked}
                              onChange={(e) => updateLineItem(idx, 'description', e.target.value)}
                              className="w-full rounded border border-[#24334d] bg-[#080d16] px-2 py-1.5 text-slate-100 focus:border-sky-400 focus:outline-none disabled:opacity-65"
                            />
                            {item.uncertainty_note && (
                              <div className="mt-1 text-[11px] text-amber-300">
                                {item.uncertainty_note}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-1.5">
                            <input
                              type="number"
                              step="any"
                              value={item.quantity}
                              disabled={isLocked}
                              onChange={(e) => updateLineItem(idx, 'quantity', e.target.value)}
                              className="w-full rounded border border-[#24334d] bg-[#080d16] px-2 py-1.5 text-right font-mono-num text-slate-100 focus:border-sky-400 focus:outline-none disabled:opacity-65"
                            />
                          </td>
                          <td className="py-2 px-1.5">
                            <input
                              type="number"
                              step="any"
                              value={item.unit_price}
                              disabled={isLocked}
                              onChange={(e) => updateLineItem(idx, 'unit_price', e.target.value)}
                              className="w-full rounded border border-[#24334d] bg-[#080d16] px-2 py-1.5 text-right font-mono-num text-slate-100 focus:border-sky-400 focus:outline-none disabled:opacity-65"
                            />
                          </td>
                          <td className="py-2 px-1.5">
                            <input
                              type="number"
                              step="any"
                              value={item.tax_rate}
                              disabled={isLocked}
                              onChange={(e) => updateLineItem(idx, 'tax_rate', e.target.value)}
                              className="w-full rounded border border-[#24334d] bg-[#080d16] px-2 py-1.5 text-right font-mono-num text-slate-100 focus:border-sky-400 focus:outline-none disabled:opacity-65"
                            />
                          </td>
                          <td className="py-2 px-1.5">
                            <input
                              type="number"
                              step="any"
                              value={item.tax_amount}
                              disabled={isLocked}
                              onChange={(e) => updateLineItem(idx, 'tax_amount', e.target.value)}
                              className="w-full rounded border border-[#24334d] bg-[#080d16] px-2 py-1.5 text-right font-mono-num text-slate-100 focus:border-sky-400 focus:outline-none disabled:opacity-65"
                            />
                          </td>
                          <td className="py-2 px-1.5">
                            <input
                              type="number"
                              step="any"
                              value={item.line_total}
                              disabled={isLocked}
                              onChange={(e) => updateLineItem(idx, 'line_total', e.target.value)}
                              className={`w-full rounded border px-2 py-1.5 text-right font-mono-num text-slate-100 focus:outline-none disabled:opacity-65 ${
                                rowMismatch
                                  ? 'border-rose-400/60 bg-rose-500/10'
                                  : 'border-[#24334d] bg-[#080d16] focus:border-sky-400'
                              }`}
                            />
                          </td>
                          {!isLocked && (
                            <td className="py-2 pl-2 text-right">
                              <button
                                type="button"
                                onClick={() => removeLineItem(idx)}
                                className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                                aria-label="Remove line item"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Financial Totals */}
          <section className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
            <h2 className="text-sm font-semibold text-slate-100">Financial Summary ({currency})</h2>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5">
              <FieldInput
                label="Subtotal"
                type="number"
                step="any"
                value={form.subtotal}
                onChange={(v) => setField('subtotal', v)}
                disabled={isLocked}
                mono
                isUncertain={Boolean(uncertainMap.subtotal)}
                isFailed={failedCheckKeys.has('line_items_sum_matches_subtotal')}
                evidence={evidenceMap.subtotal}
              />
              <FieldInput
                label="Total Tax"
                type="number"
                step="any"
                value={form.total_tax}
                onChange={(v) => setField('total_tax', v)}
                disabled={isLocked}
                mono
                isUncertain={Boolean(uncertainMap.total_tax)}
                evidence={evidenceMap.total_tax}
              />
              <FieldInput
                label="Discount"
                type="number"
                step="any"
                value={form.discount}
                onChange={(v) => setField('discount', v)}
                disabled={isLocked}
                mono
                isUncertain={Boolean(uncertainMap.discount)}
              />
              <FieldInput
                label="Grand Total"
                type="number"
                step="any"
                value={form.grand_total}
                onChange={(v) => setField('grand_total', v)}
                disabled={isLocked}
                mono
                isMissing={form.grand_total === ''}
                isUncertain={Boolean(uncertainMap.grand_total)}
                isFailed={failedCheckKeys.has('totals_reconciliation')}
                evidence={evidenceMap.grand_total}
              />
              <FieldInput
                label="Amount Due"
                type="number"
                step="any"
                value={form.amount_due}
                onChange={(v) => setField('amount_due', v)}
                disabled={isLocked}
                mono
                isUncertain={Boolean(uncertainMap.amount_due)}
                isFailed={failedCheckKeys.has('amount_due_consistency')}
                evidence={evidenceMap.amount_due}
              />
            </div>
          </section>

          {/* Deterministic Validation Results */}
          <section className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">
                Deterministic Validation Results
              </h2>
              <ValidationStatus status={invoice.validation_status} />
            </div>

            <div className="mt-4 divide-y divide-[#1e2b42]">
              {validationResults.length === 0 ? (
                <p className="py-4 text-xs text-slate-500">
                  Validation results have not been generated yet.
                </p>
              ) : (
                validationResults.map((check) => (
                  <div key={check.check_key} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-100">
                        {check.validation_name}
                      </span>
                      <ValidationStatus status={check.status} />
                    </div>
                    <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                      {check.explanation}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                      <span>
                        Expected:{' '}
                        <span className="font-mono text-slate-300">
                          {check.expected_value || '—'}
                        </span>
                      </span>
                      <span>
                        Actual:{' '}
                        <span className="font-mono text-slate-300">
                          {check.actual_value || '—'}
                        </span>
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {!isLocked && warningChecks.length > 0 && (
              <label className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-400/25 bg-amber-500/8 p-3 text-xs text-amber-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={warningsAck}
                  onChange={(e) => setWarningsAck(e.target.checked)}
                  className="mt-0.5 rounded border-[#354a6e] bg-[#080d16] text-amber-400 focus:ring-amber-400"
                />
                <span>
                  I have reviewed all {warningChecks.length} validation warning(s) above and confirm they are acceptable for payment processing.
                </span>
              </label>
            )}
          </section>

          {/* Human Verification Decision Bar */}
          <section className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
            <h2 className="text-sm font-semibold text-slate-100">Human Verification Decision</h2>

            {isLocked ? (
              <div className="mt-3 rounded-lg border border-emerald-400/25 bg-emerald-500/8 p-4 text-xs text-emerald-200">
                <div className="font-semibold text-emerald-300">
                  Approved for payment by {invoice.reviewed_by || 'Accounts Clerk'} on{' '}
                  {formatDateTime(invoice.reviewed_at)}
                </div>
                {invoice.review_notes && (
                  <p className="mt-1.5 text-slate-300">Notes: {invoice.review_notes}</p>
                )}
              </div>
            ) : (
              <>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300">
                      Reviewer Name
                    </label>
                    <input
                      type="text"
                      value={actor}
                      onChange={(e) => setActor(e.target.value)}
                      maxLength={120}
                      className="mt-1.5 w-full rounded-lg border border-[#24334d] bg-[#080d16] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-300">
                      Verification Notes
                    </label>
                    <input
                      type="text"
                      value={form.review_notes}
                      onChange={(e) => {
                        setField('review_notes', e.target.value);
                        setApproveNote(e.target.value);
                      }}
                      placeholder="Optional note (required when overriding a duplicate warning)"
                      className="mt-1.5 w-full rounded-lg border border-[#24334d] bg-[#080d16] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                  </div>
                </div>

                {approvalBlockers.length > 0 && (
                  <div className="mt-4 rounded-lg border border-amber-400/25 bg-amber-500/6 px-4 py-3 text-xs text-amber-200">
                    <div className="font-medium text-amber-300">
                      Approval requirements remaining:
                    </div>
                    <ul className="mt-1 list-disc pl-4 space-y-0.5 text-slate-300">
                      {approvalBlockers.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setApproveNote(form.review_notes || '');
                      setModalMode('approve');
                    }}
                    disabled={actionBusy || approvalBlockers.length > 0}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Approve Invoice
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalMode('manual')}
                    disabled={actionBusy}
                    className="inline-flex items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-400/20 disabled:opacity-40 whitespace-nowrap"
                  >
                    <AlertTriangle className="h-4 w-4" />
                    Mark for Manual Review
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalMode('reject')}
                    disabled={actionBusy}
                    className="inline-flex items-center gap-2 rounded-lg border border-rose-400/40 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-40 whitespace-nowrap"
                  >
                    <XCircle className="h-4 w-4" />
                    Reject Invoice
                  </button>
                </div>
              </>
            )}
          </section>

          {/* Invoice Audit History */}
          <section className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
            <h2 className="text-sm font-semibold text-slate-100">Audit History</h2>
            <div className="mt-3 divide-y divide-[#1e2b42]">
              {(invoice.audit_logs || []).length === 0 ? (
                <p className="py-4 text-xs text-slate-500">No audit events recorded.</p>
              ) : (
                invoice.audit_logs.map((log) => (
                  <div key={log.id} className="py-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-sky-300">
                        {AUDIT_EVENT_LABELS[log.event_type] || log.event_type}
                      </span>
                      <span className="font-mono-num text-slate-500">
                        {formatDateTime(log.created_at)}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-300">{log.summary}</p>
                    <div className="mt-0.5 text-slate-500">Actor: {log.actor}</div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Confirmation Modals */}
      <ConfirmModal
        open={modalMode === 'approve'}
        title="Confirm Invoice Approval"
        description={`You are approving ${invoice.invoice_number || `Invoice #${invoice.id}`} from ${invoice.vendor_name || 'Unknown Vendor'} for ${formatCurrency(invoice.grand_total, currency)}. Approved invoices are locked from further edits to prevent duplicate payments.`}
        confirmLabel="Confirm Approval"
        tone="primary"
        busy={actionBusy}
        confirmDisabled={duplicateMatches.length > 0 && !approveNote.trim()}
        onConfirm={handleConfirmApprove}
        onClose={() => setModalMode(null)}
      >
        <label className="block text-xs font-medium text-slate-300">
          Approval Note {duplicateMatches.length > 0 ? '(Required for duplicate override)' : '(Optional)'}
        </label>
        <textarea
          rows={3}
          value={approveNote}
          onChange={(e) => setApproveNote(e.target.value)}
          placeholder={
            duplicateMatches.length > 0
              ? 'Explain why this invoice is not a duplicate payment...'
              : 'Optional verification comment...'
          }
          className="mt-1.5 w-full rounded-lg border border-[#24334d] bg-[#080d16] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
        />
      </ConfirmModal>

      <ConfirmModal
        open={modalMode === 'reject'}
        title="Confirm Invoice Rejection"
        description="Provide a reason for rejecting this supplier invoice. Rejected invoices remain in the audit log."
        confirmLabel="Reject Invoice"
        tone="danger"
        busy={actionBusy}
        confirmDisabled={!rejectReason.trim()}
        onConfirm={handleConfirmReject}
        onClose={() => setModalMode(null)}
      >
        <label className="block text-xs font-medium text-slate-300">
          Rejection Reason (Required)
        </label>
        <textarea
          rows={3}
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          placeholder="e.g., Duplicate of INV-2026-0142 already paid on 12 Nov..."
          className="mt-1.5 w-full rounded-lg border border-[#24334d] bg-[#080d16] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-rose-400 focus:outline-none"
        />
      </ConfirmModal>

      <ConfirmModal
        open={modalMode === 'manual'}
        title="Mark for Manual Review"
        description="Escalate this invoice for secondary finance review without approving or rejecting it."
        confirmLabel="Mark for Review"
        tone="amber"
        busy={actionBusy}
        onConfirm={handleConfirmManualReview}
        onClose={() => setModalMode(null)}
      >
        <label className="block text-xs font-medium text-slate-300">
          Review Note (Optional)
        </label>
        <textarea
          rows={3}
          value={manualNote}
          onChange={(e) => setManualNote(e.target.value)}
          placeholder="Describe what needs secondary verification..."
          className="mt-1.5 w-full rounded-lg border border-[#24334d] bg-[#080d16] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
        />
      </ConfirmModal>
    </Layout>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  type = 'text',
  step,
  disabled,
  mono,
  placeholder,
  isMissing,
  isUncertain,
  isFailed,
  evidence,
  uncertainNote,
}) {
  return (
    <div>
      <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-300">
        <span>{label}</span>
        {isFailed ? (
          <span className="text-[11px] font-medium text-rose-400">Check failed</span>
        ) : isUncertain ? (
          <span className="text-[11px] font-medium text-amber-300">Uncertain</span>
        ) : isMissing ? (
          <span className="text-[11px] font-medium text-amber-300/90">Missing</span>
        ) : null}
      </label>
      <input
        type={type}
        step={step}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`mt-1.5 w-full rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none disabled:opacity-65 ${
          mono ? 'font-mono-num' : ''
        } ${inputStateClass({ isMissing, isUncertain, isFailed })}`}
      />
      {uncertainNote && (
        <p className="mt-1 text-[11px] text-amber-300/90">{uncertainNote}</p>
      )}
      {!uncertainNote && evidence && (
        <p className="mt-1 truncate text-[11px] text-slate-500" title={evidence}>
          Evidence: &ldquo;{evidence}&rdquo;
        </p>
      )}
    </div>
  );
}
