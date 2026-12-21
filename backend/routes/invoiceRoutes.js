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

const router = express.Router();

// Health & MySQL connectivity
router.get('/health', getHealth);
router.post('/health/reconnect-db', retryDbConnection);

// Dashboard analytics (dynamic from MySQL)
router.get('/dashboard/stats', getDashboardStats);

// Audit logs
router.get('/audit-logs', getAuditLogs);

// Vendors list for filtering
router.get('/vendors', getVendors);

// Invoices CRUD & workflow
router.get('/invoices', getInvoices);
router.post('/invoices/upload', uploadInvoiceFile, uploadAndProcessInvoice);
router.get('/invoices/:id', getInvoiceById);
router.get('/invoices/:id/document', getInvoiceDocument);
router.put('/invoices/:id', updateInvoice);
router.post('/invoices/:id/extract', reextractInvoice);
router.post('/invoices/:id/validate', revalidateInvoice);
router.post('/invoices/:id/check-duplicates', recheckDuplicates);
router.post('/invoices/:id/approve', approveInvoice);
router.post('/invoices/:id/reject', rejectInvoice);
router.post('/invoices/:id/manual-review', markManualReview);

export default router;
