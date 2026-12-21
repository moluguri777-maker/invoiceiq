import axios from 'axios';

export const apiClient = axios.create({
  baseURL: '/api',
  timeout: 120000,
  headers: {
    Accept: 'application/json',
  },
});

export function getApiErrorInfo(err) {
  const data = err?.response?.data;
  return {
    status: err?.response?.status || 0,
    code: data?.code || err?.code || 'NETWORK_ERROR',
    message:
      data?.message ||
      data?.error ||
      err?.message ||
      'Unable to reach the InvoiceIQ backend server.',
    details: data?.details || null,
    isDbUnavailable: data?.code === 'DB_UNAVAILABLE' || err?.response?.status === 503 && data?.code === 'DB_UNAVAILABLE',
  };
}

export const invoiceApi = {
  getHealth: () => apiClient.get('/health').then((r) => r.data),
  reconnectDb: () => apiClient.post('/health/reconnect-db').then((r) => r.data),
  getDashboardStats: () => apiClient.get('/dashboard/stats').then((r) => r.data),
  getVendors: () => apiClient.get('/vendors').then((r) => r.data),
  getInvoices: (params) => apiClient.get('/invoices', { params }).then((r) => r.data),
  getInvoiceById: (id) => apiClient.get(`/invoices/${id}`).then((r) => r.data),
  getDocumentUrl: (id) => `/api/invoices/${id}/document`,
  uploadInvoice: (file, onUploadProgress, actor = 'Accounts Clerk') => {
    const formData = new FormData();
    formData.append('invoice', file);
    formData.append('actor', actor);
    return apiClient
      .post('/invoices/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress,
      })
      .then((r) => r.data);
  },
  updateInvoice: (id, payload) =>
    apiClient.put(`/invoices/${id}`, payload).then((r) => r.data),
  reextractInvoice: (id, actor = 'Accounts Clerk') =>
    apiClient.post(`/invoices/${id}/extract`, { actor }).then((r) => r.data),
  revalidateInvoice: (id, actor = 'Accounts Clerk') =>
    apiClient.post(`/invoices/${id}/validate`, { actor }).then((r) => r.data),
  recheckDuplicates: (id, actor = 'Accounts Clerk') =>
    apiClient.post(`/invoices/${id}/check-duplicates`, { actor }).then((r) => r.data),
  approveInvoice: (id, payload) =>
    apiClient.post(`/invoices/${id}/approve`, payload).then((r) => r.data),
  rejectInvoice: (id, payload) =>
    apiClient.post(`/invoices/${id}/reject`, payload).then((r) => r.data),
  markManualReview: (id, payload) =>
    apiClient.post(`/invoices/${id}/manual-review`, payload).then((r) => r.data),
  getAuditLogs: (params) => apiClient.get('/audit-logs', { params }).then((r) => r.data),
};

export function formatCurrency(value, currency = 'GBP') {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return '—';
  }
  const code = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency.toUpperCase())
    ? currency.toUpperCase()
    : 'GBP';
  try {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(value));
  } catch {
    return `${code} ${Number(value).toFixed(2)}`;
  }
}

export function formatDate(value) {
  if (!value) return '—';
  const str = String(value);
  const datePart = str.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    const [y, m, d] = datePart.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) return str;
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const STATUS_LABELS = {
  uploaded: 'Uploaded',
  extracting: 'Extracting',
  pending_verification: 'Pending Verification',
  manual_review: 'Manual Review',
  flagged: 'Flagged',
  approved: 'Approved',
  rejected: 'Rejected',
  extraction_failed: 'Extraction Failed',
};

export const VALIDATION_LABELS = {
  pending: 'Pending',
  passed: 'Passed',
  warning: 'Warnings',
  failed: 'Failed',
  PASSED: 'Passed',
  WARNING: 'Warning',
  FAILED: 'Failed',
  NOT_VERIFIABLE: 'Not Verifiable',
};

export const DUPLICATE_LABELS = {
  pending: 'Pending',
  clear: 'Clear',
  potential_duplicate: 'Potential Duplicate',
  exact_duplicate: 'Exact Duplicate',
};

export const AUDIT_EVENT_LABELS = {
  INVOICE_UPLOADED: 'Invoice Uploaded',
  EXTRACTION_COMPLETED: 'AI Extraction Completed',
  EXTRACTION_FAILED: 'Extraction Failed',
  INVOICE_EDITED: 'Invoice Edited',
  VALIDATION_COMPLETED: 'Validation Completed',
  DUPLICATE_DETECTED: 'Duplicate Detected',
  DUPLICATE_CHECK_CLEAR: 'Duplicate Check Clear',
  INVOICE_APPROVED: 'Invoice Approved',
  INVOICE_REJECTED: 'Invoice Rejected',
  MARKED_FOR_MANUAL_REVIEW: 'Marked for Manual Review',
};
