import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DatabaseBanner from '../components/DatabaseBanner.jsx';
import Layout from '../components/Layout.jsx';
import { formatFileSize, getApiErrorInfo, invoiceApi } from '../services/api.js';

const ALLOWED_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const ALLOWED_EXTS = ['.pdf', '.jpg', '.jpeg', '.png'];
const MAX_BYTES = 15 * 1024 * 1024;

const PIPELINE_STEPS = [
  { id: 'upload', label: 'Uploading document securely' },
  { id: 'extract', label: 'Extracting structured fields with Gemini AI' },
  { id: 'validate', label: 'Running deterministic financial validation & duplicate checks' },
  { id: 'save', label: 'Saving results to MySQL and opening review workspace' },
];

export default function UploadInvoice() {
  const navigate = useNavigate();
  const inputRef = useRef(null);

  const [health, setHealth] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [actor, setActor] = useState('Accounts Clerk');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageIndex, setStageIndex] = useState(-1);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  useEffect(() => {
    invoiceApi
      .getHealth()
      .then((res) => setHealth(res))
      .catch(() => {});
  }, []);

  const validateFile = (file) => {
    if (!file) return 'No file selected.';
    const lowerName = (file.name || '').toLowerCase();
    const hasValidExt = ALLOWED_EXTS.some((ext) => lowerName.endsWith(ext));
    const hasValidMime = !file.type || ALLOWED_TYPES.has(file.type);
    if (!hasValidMime || !hasValidExt) {
      return 'Unsupported format. Upload a PDF, JPG, JPEG, or PNG invoice.';
    }
    if (file.size === 0) {
      return 'Selected file is empty.';
    }
    if (file.size > MAX_BYTES) {
      return `File is too large (${formatFileSize(file.size)}). Maximum allowed size is 15 MB.`;
    }
    return null;
  };

  const handleSelectFile = (file) => {
    setError(null);
    setSuccessMsg(null);
    const validationErr = validateFile(file);
    if (validationErr) {
      setSelectedFile(null);
      setError(validationErr);
      return;
    }
    setSelectedFile(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleSelectFile(file);
  };

  const handleUploadSubmit = async () => {
    if (!selectedFile || uploading) return;
    setError(null);
    setSuccessMsg(null);
    setUploading(true);
    setProgress(0);
    setStageIndex(0);

    try {
      const response = await invoiceApi.uploadInvoice(
        selectedFile,
        (event) => {
          if (event.total) {
            const pct = Math.round((event.loaded * 100) / event.total);
            setProgress(pct);
            if (pct >= 100) {
              setStageIndex(1);
            }
          }
        },
        actor.trim() || 'Accounts Clerk'
      );

      setStageIndex(3);
      const createdInvoice = response?.invoice;

      if (response?.extractionWarning) {
        setSuccessMsg(
          `Invoice saved (#${createdInvoice.id}), but AI extraction returned an error: ${response.extractionWarning.message}`
        );
      } else {
        setSuccessMsg(`Invoice #${createdInvoice.id} extracted, validated, and saved.`);
      }

      if (createdInvoice?.id) {
        setTimeout(() => {
          navigate(`/invoices/${createdInvoice.id}`);
        }, 450);
      }
    } catch (err) {
      const info = getApiErrorInfo(err);
      setError(info.message);
      setStageIndex(-1);
    } finally {
      setUploading(false);
    }
  };

  return (
    <Layout
      title="Upload Invoice"
      subtitle="Submit digital PDFs or scanned supplier invoices for AI extraction, validation, and duplicate screening"
    >
      {health && !health.database?.connected && (
        <DatabaseBanner
          database={health.database}
          onRetry={async () => {
            await invoiceApi.reconnectDb().catch(() => {});
            const res = await invoiceApi.getHealth().catch(() => null);
            if (res) setHealth(res);
          }}
        />
      )}

      {health && !health.geminiConfigured && (
        <div className="mb-6 rounded-xl border border-amber-400/25 bg-[#121927] px-5 py-4 text-xs text-amber-200">
          <div className="font-semibold text-amber-300">Gemini API key not detected</div>
          <p className="mt-1 text-slate-400">
            Configure <span className="font-mono text-sky-300">GEMINI_API_KEY</span> on the backend server to run automatic extraction. Uploads will still be recorded for manual verification.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`rounded-xl border border-dashed p-8 sm:p-12 text-center transition-colors ${
              dragActive
                ? 'border-sky-400 bg-sky-400/8'
                : 'border-[#2b3d5c] bg-[#0f1726] hover:border-sky-400/50'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleSelectFile(file);
                e.target.value = '';
              }}
            />

            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-sky-400/25 bg-sky-400/10 text-sky-300">
              <Upload className="h-5 w-5" />
            </div>

            <h2 className="mt-4 text-base font-semibold text-slate-100">
              Drag and drop an invoice document
            </h2>
            <p className="mt-1.5 text-sm text-slate-400">
              Supports digital PDFs, scanned PDFs, and JPG, JPEG, or PNG images up to 15 MB.
            </p>

            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              className="mt-6 inline-flex items-center gap-2 rounded-lg border border-[#2d4061] bg-[#162136] px-5 py-2.5 text-xs font-semibold text-slate-100 transition-colors hover:border-sky-400/60 hover:text-sky-200 disabled:opacity-50"
            >
              Browse Files
            </button>
          </div>

          {selectedFile && (
            <div className="mt-4 flex flex-col gap-4 rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-400/12 text-sky-300">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-100">
                    {selectedFile.name}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono-num">{formatFileSize(selectedFile.size)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedFile.type}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedFile(null)}
                  disabled={uploading}
                  className="rounded-lg p-2 text-slate-400 hover:bg-[#162136] hover:text-slate-100 disabled:opacity-40"
                  aria-label="Remove selected file"
                >
                  <X className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleUploadSubmit}
                  disabled={uploading}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-400 px-5 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300 disabled:opacity-60 whitespace-nowrap"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Processing...
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5" />
                      Upload &amp; Extract
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {uploading && (
            <div className="mt-4 rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-200">
                  {stageIndex === 0
                    ? 'Uploading file to secure storage...'
                    : stageIndex === 1
                    ? 'Analyzing document with Gemini AI & validating totals...'
                    : 'Finalizing MySQL record...'}
                </span>
                <span className="font-mono-num text-sky-300">{progress}%</span>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1a263b]">
                <div
                  className="h-full bg-sky-400 transition-all duration-200"
                  style={{ width: `${Math.max(progress, 8)}%` }}
                />
              </div>

              <ol className="mt-4 space-y-2">
                {PIPELINE_STEPS.map((step, idx) => {
                  const done = stageIndex > idx;
                  const active = stageIndex === idx;
                  return (
                    <li
                      key={step.id}
                      className={`flex items-center gap-2.5 text-xs ${
                        done ? 'text-emerald-400' : active ? 'text-sky-300' : 'text-slate-500'
                      }`}
                    >
                      {done ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      ) : active ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                      ) : (
                        <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-600" />
                      )}
                      {step.label}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {error && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>{successMsg}</span>
            </div>
          )}
        </div>

        {/* Right column guidance */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
            <label htmlFor="uploader-name" className="block text-xs font-medium text-slate-300">
              Submitted By (Audit Trail)
            </label>
            <input
              id="uploader-name"
              type="text"
              value={actor}
              onChange={(e) => setActor(e.target.value)}
              maxLength={120}
              placeholder="Accounts Clerk"
              className="mt-2 w-full rounded-lg border border-[#24334d] bg-[#080d16] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <p className="mt-2 text-xs text-slate-500">
              Recorded alongside the upload event in the MySQL audit log.
            </p>
          </div>

          <div className="rounded-xl border border-[#1e2b42] bg-[#0f1726] p-5">
            <h3 className="text-sm font-semibold text-slate-100">Processing Workflow</h3>
            <ul className="mt-3 space-y-3 text-xs text-slate-400 leading-relaxed">
              <li>
                <span className="font-medium text-slate-200">01. Visual Extraction:</span> Both digital PDFs and scanned documents are sent to Gemini AI to preserve printed numbers without inventing missing values.
              </li>
              <li>
                <span className="font-medium text-slate-200">02. Financial Validation:</span> A deterministic JavaScript engine verifies dates, line-item math, subtotal sums, tax/discount totals, and amount due.
              </li>
              <li>
                <span className="font-medium text-slate-200">03. Duplicate Screening:</span> Incoming invoices are matched against existing MySQL records by normalized vendor, invoice number, file checksum, and amount/date proximity.
              </li>
              <li>
                <span className="font-medium text-slate-200">04. Human Approval:</span> AI never approves payments. An accounts clerk must review findings and confirm approval or rejection.
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </Layout>
  );
}
