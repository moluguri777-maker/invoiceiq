
import express from 'express';

import {
  approveInvoice,
  getAuditLogs,
  getDashboardStats,
  getHealth,
  getInvoiceById,
  getInvoiceDocument,
  getInvoices,
  getVendors,
  markManualReview,
  recheckDuplicates,
  reextractInvoice,
  rejectInvoice,
  retryDbConnection,
  revalidateInvoice,
  updateInvoice,
  uploadAndProcessInvoice,
} from '../controllers/invoiceController.js';

import { uploadInvoiceFile } from '../middleware/uploadMiddleware.js';

import {
  requireAuth,
  requireRole,
  requireCsrf,
} from '../middleware/authMiddleware.js';

const router = express.Router();

const ADMIN = requireRole('admin');
const CLERK = requireRole('admin', 'clerk');
const APPROVER = requireRole('admin', 'approver');
const ALL_ROLES = requireRole('admin', 'clerk', 'approver');

// All invoice API endpoints require an authenticated user.
router.use(requireAuth);

// Health & MySQL connectivity
router.get('/health', getHealth);
router.post(
  '/health/reconnect-db',
  ADMIN,
  requireCsrf,
  retryDbConnection
);

// Dashboard analytics
router.get('/dashboard/stats', ALL_ROLES, getDashboardStats);

// Audit logs
router.get('/audit-logs', APPROVER, getAuditLogs);

// Vendors list
router.get('/vendors', ALL_ROLES, getVendors);

// Invoice viewing
router.get('/invoices', ALL_ROLES, getInvoices);
router.get('/invoices/:id', ALL_ROLES, getInvoiceById);
router.get('/invoices/:id/document', ALL_ROLES, getInvoiceDocument);

// Invoice upload
router.post(
  '/invoices/upload',
  CLERK,
  requireCsrf,
  uploadInvoiceFile,
  uploadAndProcessInvoice
);

// Invoice editing
router.put(
  '/invoices/:id',
  CLERK,
  requireCsrf,
  updateInvoice
);

// Invoice processing
router.post(
  '/invoices/:id/extract',
  CLERK,
  requireCsrf,
  reextractInvoice
);

router.post(
  '/invoices/:id/validate',
  CLERK,
  requireCsrf,
  revalidateInvoice
);

router.post(
  '/invoices/:id/check-duplicates',
  CLERK,
  requireCsrf,
  recheckDuplicates
);

// Manual review
router.post(
  '/invoices/:id/manual-review',
  ALL_ROLES,
  requireCsrf,
  markManualReview
);

// Approval and rejection
router.post(
  '/invoices/:id/approve',
  APPROVER,
  requireCsrf,
  approveInvoice
);

router.post(
  '/invoices/:id/reject',
  APPROVER,
  requireCsrf,
  rejectInvoice
);

export default router;
