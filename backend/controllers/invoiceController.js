import crypto from 'crypto';
import fs from 'fs';
import { getPool, initDatabase, pingDatabase } from '../config/db.js';
import { resolveUploadPath, verifyUploadedFileSignature } from '../middleware/uploadMiddleware.js';
import { detectDuplicates } from '../services/duplicateDetectionService.js';
import { isGeminiConfigured } from '../services/geminiService.js';
import { processInvoiceDocument } from '../services/invoiceExtractionService.js';
import { validateInvoice } from '../services/validationService.js';
import {
  normalizeCurrency,
  normalizeInvoiceNumber,
  normalizeVendorName,
  toNullableIsoDate,
  toNullableNumber,
} from '../utils/invoiceNormalizer.js';

function safeJsonParse(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function serializeInvoiceRow(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    original_filename: row.original_filename,
    file_mime_type: row.file_mime_type,
    file_size_bytes: Number(row.file_size_bytes),
    document_type: row.document_type,
    vendor_name: row.vendor_name,
    normalized_vendor_name: row.normalized_vendor_name,
    vendor_address: row.vendor_address,
    vendor_email: row.vendor_email,
    vendor_phone: row.vendor_phone,
    invoice_number: row.invoice_number,
    normalized_invoice_number: row.normalized_invoice_number,
    invoice_date: row.invoice_date,
    due_date: row.due_date,
    purchase_order_number: row.purchase_order_number,
    currency: row.currency,
    subtotal: toNullableNumber(row.subtotal),
    total_tax: toNullableNumber(row.total_tax),
    discount: toNullableNumber(row.discount),
    grand_total: toNullableNumber(row.grand_total),
    amount_due: toNullableNumber(row.amount_due),
    status: row.status,
    validation_status: row.validation_status,
    duplicate_status: row.duplicate_status,
    duplicate_matches: safeJsonParse(row.duplicate_matches_json, []),
    uncertain_fields: safeJsonParse(row.uncertain_fields_json, []),
    evidence: safeJsonParse(row.evidence_json, {}),
    extraction_notes: row.extraction_notes,
    extraction_error: row.extraction_error,
    warnings_acknowledged: Boolean(row.warnings_acknowledged),
    duplicate_reviewed: Boolean(row.duplicate_reviewed),
    review_notes: row.review_notes,
    reviewed_by: row.reviewed_by,
    reviewed_at: row.reviewed_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function serializeLineItem(row) {
  return {
    id: Number(row.id),
    invoice_id: Number(row.invoice_id),
    line_order: Number(row.line_order),
    description: row.description,
    quantity: toNullableNumber(row.quantity),
    unit_price: toNullableNumber(row.unit_price),
    tax_rate: toNullableNumber(row.tax_rate),
    tax_amount: toNullableNumber(row.tax_amount),
    line_total: toNullableNumber(row.line_total),
    is_uncertain: Boolean(row.is_uncertain),
    uncertainty_note: row.uncertainty_note,
  };
}

async function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function writeAuditLog(executor, { invoiceId = null, eventType, actor = 'system', summary, details = null }) {
  await executor.query(
    `INSERT INTO audit_logs (invoice_id, event_type, actor, summary, details_json)
     VALUES (?, ?, ?, ?, ?)`,
    [invoiceId, eventType, actor, summary.slice(0, 500), details ? JSON.stringify(details) : null]
  );
}

async function fetchFullInvoice(executor, invoiceId) {
  const [rows] = await executor.query('SELECT * FROM invoices WHERE id = ? LIMIT 1', [invoiceId]);
  if (!rows.length) return null;

  const invoice = serializeInvoiceRow(rows[0]);
  const [lineItems] = await executor.query(
    'SELECT * FROM invoice_line_items WHERE invoice_id = ? ORDER BY line_order ASC, id ASC',
    [invoiceId]
  );
  const [validationResults] = await executor.query(
    'SELECT id, check_key, validation_name, status, expected_value, actual_value, explanation, created_at FROM invoice_validation_results WHERE invoice_id = ? ORDER BY id ASC',
    [invoiceId]
  );
  const [auditLogs] = await executor.query(
    'SELECT id, invoice_id, event_type, actor, summary, details_json, created_at FROM audit_logs WHERE invoice_id = ? ORDER BY created_at DESC, id DESC',
    [invoiceId]
  );

  return {
    ...invoice,
    line_items: lineItems.map(serializeLineItem),
    validation_results: validationResults,
    audit_logs: auditLogs.map((log) => ({
      ...log,
      id: Number(log.id),
      invoice_id: log.invoice_id ? Number(log.invoice_id) : null,
      details: safeJsonParse(log.details_json, null),
    })),
  };
}

function parsePositiveInt(val, fallback) {
  const num = Number(val);
  return Number.isInteger(num) && num > 0 ? num : fallback;
}

function getAuthenticatedActor(req) {
  const username = req.session?.user?.username;

  if (typeof username !== 'string' || !username.trim()) {
    const error = new Error('Authenticated user identity is missing.');
    error.status = 401;
    error.code = 'AUTH_REQUIRED';
    throw error;
  }

  return username.trim().slice(0, 120);
}

function deriveWorkflowStatus({ currentStatus, validationStatus, duplicateStatus, hasUncertain }) {
  if (currentStatus === 'approved' || currentStatus === 'rejected') return currentStatus;
  const hasDuplicate =
    duplicateStatus === 'potential_duplicate' || duplicateStatus === 'exact_duplicate';
  if (validationStatus === 'failed' || hasDuplicate) {
    return 'flagged';
  }
  if (hasUncertain || validationStatus === 'warning') {
    return 'pending_verification';
  }
  return 'pending_verification';
}

async function runExtractionAndPersist(invoiceId, { filePath, mimeType, originalFilename, fileSha256, actor }) {
  const pool = getPool();

  await pool.query('UPDATE invoices SET status = ?, extraction_error = NULL WHERE id = ?', [
    'extracting',
    invoiceId,
  ]);

  let extracted;
  try {
    extracted = await processInvoiceDocument({
      filePath,
      mimeType,
      originalFilename,
    });
  } catch (err) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(
        'UPDATE invoices SET status = ?, extraction_error = ? WHERE id = ?',
        ['extraction_failed', err.message || 'AI extraction failed.', invoiceId]
      );
      await writeAuditLog(conn, {
        invoiceId,
        eventType: 'EXTRACTION_FAILED',
        actor: 'gemini-ai',
        summary: `AI extraction failed for ${originalFilename}.`,
        details: { error: err.message, code: err.code || 'EXTRACTION_FAILED' },
      });
      await conn.commit();
    } catch {
      await conn.rollback();
    } finally {
      conn.release();
    }
    throw err;
  }

  const validation = validateInvoice(extracted, extracted.line_items);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const dupResult = await detectDuplicates(
      conn,
      {
        ...extracted,
        file_sha256: fileSha256,
      },
      invoiceId
    );

    const nextStatus = deriveWorkflowStatus({
      currentStatus: 'extracting',
      validationStatus: validation.validation_status,
      duplicateStatus: dupResult.duplicate_status,
      hasUncertain: extracted.uncertain_fields.length > 0,
    });

    await conn.query(
      `UPDATE invoices SET
        document_type = ?,
        vendor_name = ?,
        normalized_vendor_name = ?,
        vendor_address = ?,
        vendor_email = ?,
        vendor_phone = ?,
        invoice_number = ?,
        normalized_invoice_number = ?,
        invoice_date = ?,
        due_date = ?,
        purchase_order_number = ?,
        currency = ?,
        subtotal = ?,
        total_tax = ?,
        discount = ?,
        grand_total = ?,
        amount_due = ?,
        status = ?,
        validation_status = ?,
        duplicate_status = ?,
        duplicate_matches_json = ?,
        uncertain_fields_json = ?,
        evidence_json = ?,
        extraction_notes = ?,
        raw_extraction_json = ?,
        extraction_error = NULL,
        warnings_acknowledged = 0,
        duplicate_reviewed = 0
      WHERE id = ?`,
      [
        extracted.document_type,
        extracted.vendor_name,
        extracted.normalized_vendor_name,
        extracted.vendor_address,
        extracted.vendor_email,
        extracted.vendor_phone,
        extracted.invoice_number,
        extracted.normalized_invoice_number,
        extracted.invoice_date,
        extracted.due_date,
        extracted.purchase_order_number,
        extracted.currency,
        extracted.subtotal,
        extracted.total_tax,
        extracted.discount,
        extracted.grand_total,
        extracted.amount_due,
        nextStatus,
        validation.validation_status,
        dupResult.duplicate_status,
        JSON.stringify(dupResult.matches),
        JSON.stringify(extracted.uncertain_fields),
        JSON.stringify(extracted.evidence),
        extracted.extraction_notes,
        JSON.stringify(extracted.raw_extraction),
        invoiceId,
      ]
    );

    await conn.query('DELETE FROM invoice_line_items WHERE invoice_id = ?', [invoiceId]);
    for (const item of extracted.line_items) {
      await conn.query(
        `INSERT INTO invoice_line_items
          (invoice_id, line_order, description, quantity, unit_price, tax_rate, tax_amount, line_total, is_uncertain, uncertainty_note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceId,
          item.line_order,
          item.description,
          item.quantity,
          item.unit_price,
          item.tax_rate,
          item.tax_amount,
          item.line_total,
          item.is_uncertain ? 1 : 0,
          item.uncertainty_note,
        ]
      );
    }

    await conn.query('DELETE FROM invoice_validation_results WHERE invoice_id = ?', [invoiceId]);
    for (const check of validation.results) {
      await conn.query(
        `INSERT INTO invoice_validation_results
          (invoice_id, check_key, validation_name, status, expected_value, actual_value, explanation)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceId,
          check.check_key,
          check.validation_name,
          check.status,
          check.expected_value,
          check.actual_value,
          check.explanation,
        ]
      );
    }

    await writeAuditLog(conn, {
      invoiceId,
      eventType: 'EXTRACTION_COMPLETED',
      actor: 'gemini-ai',
      summary: `AI extracted ${extracted.line_items.length} line item(s) from ${originalFilename} (${extracted.document_type}).`,
      details: {
        model: extracted.model_used,
        document_type: extracted.document_type,
        uncertain_field_count: extracted.uncertain_fields.length,
        triggered_by: actor,
      },
    });

    await writeAuditLog(conn, {
      invoiceId,
      eventType: 'VALIDATION_COMPLETED',
      actor: 'validation-engine',
      summary: `Deterministic financial validation finished with status: ${validation.validation_status.toUpperCase()}.`,
      details: {
        validation_status: validation.validation_status,
        passed: validation.results.filter((r) => r.status === 'PASSED').length,
        warnings: validation.results.filter((r) => r.status === 'WARNING').length,
        failed: validation.results.filter((r) => r.status === 'FAILED').length,
        not_verifiable: validation.results.filter((r) => r.status === 'NOT_VERIFIABLE').length,
      },
    });

    if (dupResult.matches.length > 0) {
      await writeAuditLog(conn, {
        invoiceId,
        eventType: 'DUPLICATE_DETECTED',
        actor: 'duplicate-detector',
        summary: `${dupResult.duplicate_status === 'exact_duplicate' ? 'Exact' : 'Potential'} duplicate detected (${dupResult.matches.length} matching invoice record(s)).`,
        details: {
          duplicate_status: dupResult.duplicate_status,
          matched_ids: dupResult.matches.map((m) => m.matched_invoice_id),
        },
      });
    }

    await conn.commit();
    return fetchFullInvoice(conn, invoiceId);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function getHealth(_req, res) {
  const dbStatus = await pingDatabase();
  res.json({
    ok: true,
    service: 'InvoiceIQ API',
    geminiConfigured: isGeminiConfigured(),
    database: dbStatus,
  });
}

export async function retryDbConnection(_req, res) {
  const dbStatus = await initDatabase();
  res.status(dbStatus.connected ? 200 : 503).json({
    database: dbStatus,
  });
}

export async function getDashboardStats(_req, res, next) {
  try {
    const pool = getPool();

    const [[counts]] = await pool.query(`
      SELECT
        COUNT(*) AS total_invoices,
        SUM(CASE WHEN status IN ('pending_verification', 'manual_review', 'uploaded', 'extracting') THEN 1 ELSE 0 END) AS pending_verification,
        SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved_invoices,
        SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected_invoices,
        SUM(CASE WHEN status IN ('flagged', 'extraction_failed') OR validation_status = 'failed' OR duplicate_status IN ('potential_duplicate', 'exact_duplicate') THEN 1 ELSE 0 END) AS flagged_invoices,
        SUM(CASE WHEN duplicate_status IN ('potential_duplicate', 'exact_duplicate') THEN 1 ELSE 0 END) AS duplicates_detected,
        COALESCE(SUM(CASE WHEN status != 'rejected' THEN grand_total ELSE 0 END), 0) AS total_invoice_value,
        COALESCE(SUM(CASE WHEN status = 'approved' THEN grand_total ELSE 0 END), 0) AS approved_invoice_value
      FROM invoices
    `);

    const [currencyRows] = await pool.query(`
      SELECT currency, COUNT(*) AS count, COALESCE(SUM(grand_total), 0) AS total
      FROM invoices
      WHERE status != 'rejected' AND grand_total IS NOT NULL
      GROUP BY currency
      ORDER BY count DESC
      LIMIT 5
    `);

    const [recentInvoices] = await pool.query(`
      SELECT id, original_filename, vendor_name, invoice_number, invoice_date, due_date,
             grand_total, currency, status, validation_status, duplicate_status, created_at
      FROM invoices
      ORDER BY created_at DESC, id DESC
      LIMIT 8
    `);

    const [activityRows] = await pool.query(`
      SELECT
        DATE_FORMAT(created_at, '%Y-%m-%d') AS day,
        COUNT(*) AS uploaded,
        SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved,
        SUM(CASE WHEN status = 'flagged' OR validation_status = 'failed' OR duplicate_status != 'clear' THEN 1 ELSE 0 END) AS flagged
      FROM invoices
      WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
      GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
      ORDER BY day ASC
    `);

    const [statusRows] = await pool.query(`
      SELECT status, COUNT(*) AS count
      FROM invoices
      GROUP BY status
      ORDER BY count DESC
    `);

    const [validationFailures] = await pool.query(`
      SELECT
        vr.id,
        vr.invoice_id,
        vr.validation_name,
        vr.status,
        vr.expected_value,
        vr.actual_value,
        vr.explanation,
        i.vendor_name,
        i.invoice_number,
        i.status AS invoice_status,
        vr.created_at
      FROM invoice_validation_results vr
      INNER JOIN invoices i ON i.id = vr.invoice_id
      WHERE vr.status = 'FAILED'
      ORDER BY vr.created_at DESC, vr.id DESC
      LIMIT 6
    `);

    const [duplicateRows] = await pool.query(`
      SELECT id, vendor_name, invoice_number, grand_total, currency, duplicate_status,
             duplicate_matches_json, status, created_at
      FROM invoices
      WHERE duplicate_status IN ('potential_duplicate', 'exact_duplicate')
      ORDER BY updated_at DESC, id DESC
      LIMIT 6
    `);

    // Build continuous 14-day series so activity chart axes remain honest and uniform
    const activityMap = new Map(activityRows.map((r) => [r.day, r]));
    const processingActivity = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date();
      d.setUTCHours(0, 0, 0, 0);
      d.setUTCDate(d.getUTCDate() - i);
      const key = d.toISOString().slice(0, 10);
      const row = activityMap.get(key);
      processingActivity.push({
        date: key,
        label: d.toLocaleDateString('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
        uploaded: row ? Number(row.uploaded) : 0,
        approved: row ? Number(row.approved) : 0,
        flagged: row ? Number(row.flagged) : 0,
      });
    }

    res.json({
      summary: {
        totalInvoices: Number(counts.total_invoices || 0),
        pendingVerification: Number(counts.pending_verification || 0),
        approvedInvoices: Number(counts.approved_invoices || 0),
        rejectedInvoices: Number(counts.rejected_invoices || 0),
        flaggedInvoices: Number(counts.flagged_invoices || 0),
        duplicatesDetected: Number(counts.duplicates_detected || 0),
        totalInvoiceValue: Number(counts.total_invoice_value || 0),
        approvedInvoiceValue: Number(counts.approved_invoice_value || 0),
        primaryCurrency: currencyRows[0]?.currency || 'GBP',
        currencyBreakdown: currencyRows.map((r) => ({
          currency: r.currency || 'UNKNOWN',
          count: Number(r.count),
          total: Number(r.total),
        })),
      },
      recentInvoices: recentInvoices.map((r) => ({
        ...r,
        id: Number(r.id),
        grand_total: toNullableNumber(r.grand_total),
      })),
      processingActivity,
      statusDistribution: statusRows.map((r) => ({
        status: r.status,
        count: Number(r.count),
      })),
      recentValidationFailures: validationFailures.map((r) => ({
        ...r,
        id: Number(r.id),
        invoice_id: Number(r.invoice_id),
      })),
      recentDuplicateWarnings: duplicateRows.map((r) => ({
        id: Number(r.id),
        vendor_name: r.vendor_name,
        invoice_number: r.invoice_number,
        grand_total: toNullableNumber(r.grand_total),
        currency: r.currency,
        duplicate_status: r.duplicate_status,
        status: r.status,
        created_at: r.created_at,
        matches: safeJsonParse(r.duplicate_matches_json, []),
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function uploadAndProcessInvoice(req, res, next) {
  const file = req.file;
  if (!file) {
    return res.status(400).json({
      error: 'No invoice file provided',
      code: 'FILE_REQUIRED',
      message: 'Please attach a PDF, JPG, JPEG, or PNG invoice document.',
    });
  }

  let invoiceId = null;
  try {
    const validSignature = await verifyUploadedFileSignature(file.path, file.mimetype);
    if (!validSignature) {
      await fs.promises.unlink(file.path).catch(() => {});
      return res.status(400).json({
        error: 'Invalid document signature',
        code: 'INVALID_FILE_SIGNATURE',
        message: 'The uploaded file content does not match its declared PDF/image format.',
      });
    }

    const pool = getPool();
    const fileSha256 = await computeFileSha256(file.path);
    const actor = getAuthenticatedActor(req);
    const safeOriginalName = String(file.originalname || 'invoice')
      .replace(/[^\w.\-\s()]/g, '_')
      .slice(0, 250);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [insertRes] = await conn.query(
        `INSERT INTO invoices
          (original_filename, stored_filename, file_mime_type, file_size_bytes, file_sha256, status, validation_status, duplicate_status)
         VALUES (?, ?, ?, ?, ?, 'uploaded', 'pending', 'pending')`,
        [safeOriginalName, file.filename, file.mimetype, file.size, fileSha256]
      );
      invoiceId = Number(insertRes.insertId);

      await writeAuditLog(conn, {
        invoiceId,
        eventType: 'INVOICE_UPLOADED',
        actor,
        summary: `Uploaded invoice document "${safeOriginalName}" (${(file.size / 1024).toFixed(1)} KB).`,
        details: {
          mime_type: file.mimetype,
          file_size_bytes: file.size,
          sha256: fileSha256,
        },
      });
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    // Run Gemini extraction + deterministic validation + MySQL duplicate checks
    const fullInvoice = await runExtractionAndPersist(invoiceId, {
      filePath: file.path,
      mimeType: file.mimetype,
      originalFilename: safeOriginalName,
      fileSha256,
      actor,
    });

    return res.status(201).json({
      invoice: fullInvoice,
    });
  } catch (err) {
    if (!invoiceId) {
      // Only remove file if DB record was never created
      await fs.promises.unlink(file.path).catch(() => {});
      return next(err);
    }

    // If invoice was saved in MySQL and only Gemini extraction failed, return 201 with partial record + error
    try {
      const pool = getPool();
      const invoice = await fetchFullInvoice(pool, invoiceId);
      return res.status(201).json({
        invoice,
        extractionWarning: {
          code: err.code || 'EXTRACTION_FAILED',
          message: err.message || 'AI extraction failed. You can retry extraction or enter values manually.',
        },
      });
    } catch {
      return next(err);
    }
  }
}

export async function reextractInvoice(req, res, next) {
  try {
    const invoiceId = parsePositiveInt(req.params.id, null);
    if (!invoiceId) {
      return res.status(400).json({ error: 'Invalid invoice ID', code: 'INVALID_ID' });
    }

    const pool = getPool();
    const [rows] = await pool.query('SELECT * FROM invoices WHERE id = ? LIMIT 1', [invoiceId]);
    if (!rows.length) {
      return res.status(404).json({ error: 'Invoice not found', code: 'NOT_FOUND' });
    }
    const existing = rows[0];
    if (existing.status === 'approved') {
      return res.status(409).json({
        error: 'Approved invoices cannot be re-extracted',
        code: 'INVOICE_LOCKED',
      });
    }

    const filePath = resolveUploadPath(existing.stored_filename);
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({
        error: 'Original invoice document file was not found on server storage',
        code: 'FILE_MISSING',
      });
    }

    const fullInvoice = await runExtractionAndPersist(invoiceId, {
      filePath,
      mimeType: existing.file_mime_type,
      originalFilename: existing.original_filename,
      fileSha256: existing.file_sha256,
      actor: getAuthenticatedActor(req),
    });

    res.json({ invoice: fullInvoice });
  } catch (err) {
    next(err);
  }
}

export async function getInvoices(req, res, next) {
  try {
    const pool = getPool();
    const page = parsePositiveInt(req.query.page, 1);
    const limit = Math.min(parsePositiveInt(req.query.limit, 15), 100);
    const offset = (page - 1) * limit;

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const validationStatus =
      typeof req.query.validationStatus === 'string' ? req.query.validationStatus.trim() : '';
    const duplicateStatus =
      typeof req.query.duplicateStatus === 'string' ? req.query.duplicateStatus.trim() : '';
    const vendor = typeof req.query.vendor === 'string' ? req.query.vendor.trim() : '';
    const flaggedOnly = req.query.flaggedOnly === 'true';

    const sortMap = {
      created_at: 'created_at',
      invoice_date: 'invoice_date',
      due_date: 'due_date',
      grand_total: 'grand_total',
      vendor_name: 'vendor_name',
    };
    const sortBy = sortMap[req.query.sortBy] || 'created_at';
    const sortDir = String(req.query.sortDir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const conditions = [];
    const params = [];

    if (search) {
      const like = `%${search}%`;
      conditions.push(
        '(vendor_name LIKE ? OR invoice_number LIKE ? OR purchase_order_number LIKE ? OR original_filename LIKE ?)'
      );
      params.push(like, like, like, like);
    }

    if (status && status !== 'all') {
      if (status === 'pending_group') {
        conditions.push("status IN ('pending_verification', 'manual_review', 'uploaded', 'extracting')");
      } else {
        conditions.push('status = ?');
        params.push(status);
      }
    }

    if (validationStatus && validationStatus !== 'all') {
      conditions.push('validation_status = ?');
      params.push(validationStatus);
    }

    if (duplicateStatus && duplicateStatus !== 'all') {
      if (duplicateStatus === 'any_duplicate') {
        conditions.push("duplicate_status IN ('potential_duplicate', 'exact_duplicate')");
      } else {
        conditions.push('duplicate_status = ?');
        params.push(duplicateStatus);
      }
    }

    if (vendor && vendor !== 'all') {
      conditions.push('vendor_name = ?');
      params.push(vendor);
    }

    if (flaggedOnly) {
      conditions.push(
        "(status IN ('flagged', 'extraction_failed') OR validation_status = 'failed' OR duplicate_status IN ('potential_duplicate', 'exact_duplicate'))"
      );
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [[countRow]] = await pool.query(
      `SELECT COUNT(*) AS total FROM invoices ${whereSql}`,
      params
    );

    const [rows] = await pool.query(
      `SELECT id, original_filename, file_mime_type, document_type, vendor_name, invoice_number,
              invoice_date, due_date, purchase_order_number, currency, grand_total, status,
              validation_status, duplicate_status, duplicate_matches_json, uncertain_fields_json,
              created_at, updated_at
       FROM invoices
       ${whereSql}
       ORDER BY (${sortBy} IS NULL) ASC, ${sortBy} ${sortDir}, id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const total = Number(countRow.total || 0);
    res.json({
      items: rows.map((row) => ({
        id: Number(row.id),
        original_filename: row.original_filename,
        file_mime_type: row.file_mime_type,
        document_type: row.document_type,
        vendor_name: row.vendor_name,
        invoice_number: row.invoice_number,
        invoice_date: row.invoice_date,
        due_date: row.due_date,
        purchase_order_number: row.purchase_order_number,
        currency: row.currency,
        grand_total: toNullableNumber(row.grand_total),
        status: row.status,
        validation_status: row.validation_status,
        duplicate_status: row.duplicate_status,
        duplicate_match_count: safeJsonParse(row.duplicate_matches_json, []).length,
        uncertain_field_count: safeJsonParse(row.uncertain_fields_json, []).length,
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getVendors(_req, res, next) {
  try {
    const pool = getPool();
    const [rows] = await pool.query(
      `SELECT DISTINCT vendor_name
       FROM invoices
       WHERE vendor_name IS NOT NULL AND TRIM(vendor_name) != ''
       ORDER BY vendor_name ASC
       LIMIT 300`
    );
    res.json({ vendors: rows.map((r) => r.vendor_name) });
  } catch (err) {
    next(err);
  }
}

export async function getInvoiceById(req, res, next) {
  try {
    const invoiceId = parsePositiveInt(req.params.id, null);
    if (!invoiceId) {
      return res.status(400).json({ error: 'Invalid invoice ID', code: 'INVALID_ID' });
    }
    const pool = getPool();
    const invoice = await fetchFullInvoice(pool, invoiceId);
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found', code: 'NOT_FOUND' });
    }
    res.json({ invoice });
  } catch (err) {
    next(err);
  }
}

export async function getInvoiceDocument(req, res, next) {
  try {
    const invoiceId = parsePositiveInt(req.params.id, null);
    if (!invoiceId) {
      return res.status(400).json({ error: 'Invalid invoice ID', code: 'INVALID_ID' });
    }
    const pool = getPool();
    const [rows] = await pool.query(
      'SELECT stored_filename, original_filename, file_mime_type FROM invoices WHERE id = ? LIMIT 1',
      [invoiceId]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Invoice not found', code: 'NOT_FOUND' });
    }
    const row = rows[0];
    const resolvedPath = resolveUploadPath(row.stored_filename);
    if (!resolvedPath || !fs.existsSync(resolvedPath)) {
      return res.status(404).json({ error: 'Stored document file not found', code: 'FILE_MISSING' });
    }

    const safeDisplayName = String(row.original_filename || 'invoice').replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', row.file_mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${safeDisplayName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');

    const stream = fs.createReadStream(resolvedPath);
    stream.on('error', next);
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
}

export async function updateInvoice(req, res, next) {
  const invoiceId = parsePositiveInt(req.params.id, null);
  if (!invoiceId) {
    return res.status(400).json({ error: 'Invalid invoice ID', code: 'INVALID_ID' });
  }

  const body = req.body || {};
  const actor = getAuthenticatedActor(req);
  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [invoiceId]);
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Invoice not found', code: 'NOT_FOUND' });
    }

    const existing = rows[0];
    if (existing.status === 'approved') {
      await conn.rollback();
      return res.status(409).json({
        error: 'Approved invoices are locked and cannot be edited.',
        code: 'INVOICE_LOCKED',
      });
    }

    const cleanText = (v) =>
      v === null || v === undefined ? null : String(v).trim() || null;

    const updatedData = {
      vendor_name: body.vendor_name !== undefined ? cleanText(body.vendor_name) : existing.vendor_name,
      vendor_address:
        body.vendor_address !== undefined ? cleanText(body.vendor_address) : existing.vendor_address,
      vendor_email:
        body.vendor_email !== undefined ? cleanText(body.vendor_email) : existing.vendor_email,
      vendor_phone:
        body.vendor_phone !== undefined ? cleanText(body.vendor_phone) : existing.vendor_phone,
      invoice_number:
        body.invoice_number !== undefined ? cleanText(body.invoice_number) : existing.invoice_number,
      invoice_date:
        body.invoice_date !== undefined ? toNullableIsoDate(body.invoice_date) : existing.invoice_date,
      due_date:
        body.due_date !== undefined ? toNullableIsoDate(body.due_date) : existing.due_date,
      purchase_order_number:
        body.purchase_order_number !== undefined
          ? cleanText(body.purchase_order_number)
          : existing.purchase_order_number,
      currency:
        body.currency !== undefined ? normalizeCurrency(body.currency) : existing.currency,
      subtotal: body.subtotal !== undefined ? toNullableNumber(body.subtotal) : toNullableNumber(existing.subtotal),
      total_tax: body.total_tax !== undefined ? toNullableNumber(body.total_tax) : toNullableNumber(existing.total_tax),
      discount: body.discount !== undefined ? toNullableNumber(body.discount) : toNullableNumber(existing.discount),
      grand_total:
        body.grand_total !== undefined ? toNullableNumber(body.grand_total) : toNullableNumber(existing.grand_total),
      amount_due:
        body.amount_due !== undefined ? toNullableNumber(body.amount_due) : toNullableNumber(existing.amount_due),
      review_notes:
        body.review_notes !== undefined ? cleanText(body.review_notes) : existing.review_notes,
    };

    updatedData.normalized_vendor_name = normalizeVendorName(updatedData.vendor_name) || null;
    updatedData.normalized_invoice_number =
      normalizeInvoiceNumber(updatedData.invoice_number) || null;

    // Validate raw date strings if user typed an invalid date
    const rawDateError =
      (body.invoice_date && !updatedData.invoice_date ? 'Invoice date must be a valid YYYY-MM-DD date.' : null) ||
      (body.due_date && !updatedData.due_date ? 'Due date must be a valid YYYY-MM-DD date.' : null);
    if (rawDateError) {
      await conn.rollback();
      return res.status(400).json({ error: rawDateError, code: 'INVALID_DATE' });
    }

    // Track changed top-level fields for audit trail
    const trackedFields = [
      'vendor_name',
      'vendor_address',
      'vendor_email',
      'vendor_phone',
      'invoice_number',
      'invoice_date',
      'due_date',
      'purchase_order_number',
      'currency',
      'subtotal',
      'total_tax',
      'discount',
      'grand_total',
      'amount_due',
    ];
    const changedFields = {};
    for (const field of trackedFields) {
      const before =
        ['subtotal', 'total_tax', 'discount', 'grand_total', 'amount_due'].includes(field)
          ? toNullableNumber(existing[field])
          : existing[field];
      const after = updatedData[field];
      if (before !== after) {
        changedFields[field] = { from: before, to: after };
      }
    }

    // Update line items if provided
    let currentLineItems;
    if (Array.isArray(body.line_items)) {
      await conn.query('DELETE FROM invoice_line_items WHERE invoice_id = ?', [invoiceId]);
      currentLineItems = [];
      for (let i = 0; i < body.line_items.length; i += 1) {
        const li = body.line_items[i] || {};
        const item = {
          line_order: i + 1,
          description: cleanText(li.description),
          quantity: toNullableNumber(li.quantity),
          unit_price: toNullableNumber(li.unit_price),
          tax_rate: toNullableNumber(li.tax_rate),
          tax_amount: toNullableNumber(li.tax_amount),
          line_total: toNullableNumber(li.line_total),
          is_uncertain: Boolean(li.is_uncertain),
          uncertainty_note: cleanText(li.uncertainty_note),
        };
        currentLineItems.push(item);
        await conn.query(
          `INSERT INTO invoice_line_items
            (invoice_id, line_order, description, quantity, unit_price, tax_rate, tax_amount, line_total, is_uncertain, uncertainty_note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            invoiceId,
            item.line_order,
            item.description,
            item.quantity,
            item.unit_price,
            item.tax_rate,
            item.tax_amount,
            item.line_total,
            item.is_uncertain ? 1 : 0,
            item.uncertainty_note,
          ]
        );
      }
    } else {
      const [itemRows] = await conn.query(
        'SELECT * FROM invoice_line_items WHERE invoice_id = ? ORDER BY line_order ASC',
        [invoiceId]
      );
      currentLineItems = itemRows.map(serializeLineItem);
    }

    // Re-run deterministic validation & duplicate checks on saved values
    const validation = validateInvoice(updatedData, currentLineItems);
    const dupResult = await detectDuplicates(
      conn,
      { ...updatedData, file_sha256: existing.file_sha256 },
      invoiceId
    );

    const nextStatus =
      existing.status === 'rejected'
        ? 'pending_verification'
        : existing.status === 'manual_review'
        ? 'manual_review'
        : deriveWorkflowStatus({
            currentStatus: existing.status,
            validationStatus: validation.validation_status,
            duplicateStatus: dupResult.duplicate_status,
            hasUncertain: safeJsonParse(existing.uncertain_fields_json, []).length > 0,
          });

    const warningsAck =
      body.warnings_acknowledged !== undefined
        ? body.warnings_acknowledged
          ? 1
          : 0
        : Object.keys(changedFields).length > 0 || Array.isArray(body.line_items)
        ? 0
        : existing.warnings_acknowledged;
    const dupAck =
      body.duplicate_reviewed !== undefined
        ? body.duplicate_reviewed
          ? 1
          : 0
        : changedFields.vendor_name || changedFields.invoice_number || changedFields.grand_total
        ? 0
        : existing.duplicate_reviewed;

    await conn.query(
      `UPDATE invoices SET
        vendor_name = ?,
        normalized_vendor_name = ?,
        vendor_address = ?,
        vendor_email = ?,
        vendor_phone = ?,
        invoice_number = ?,
        normalized_invoice_number = ?,
        invoice_date = ?,
        due_date = ?,
        purchase_order_number = ?,
        currency = ?,
        subtotal = ?,
        total_tax = ?,
        discount = ?,
        grand_total = ?,
        amount_due = ?,
        status = ?,
        validation_status = ?,
        duplicate_status = ?,
        duplicate_matches_json = ?,
        warnings_acknowledged = ?,
        duplicate_reviewed = ?,
        review_notes = ?
       WHERE id = ?`,
      [
        updatedData.vendor_name,
        updatedData.normalized_vendor_name,
        updatedData.vendor_address,
        updatedData.vendor_email,
        updatedData.vendor_phone,
        updatedData.invoice_number,
        updatedData.normalized_invoice_number,
        updatedData.invoice_date,
        updatedData.due_date,
        updatedData.purchase_order_number,
        updatedData.currency,
        updatedData.subtotal,
        updatedData.total_tax,
        updatedData.discount,
        updatedData.grand_total,
        updatedData.amount_due,
        nextStatus,
        validation.validation_status,
        dupResult.duplicate_status,
        JSON.stringify(dupResult.matches),
        warningsAck,
        dupAck,
        updatedData.review_notes,
        invoiceId,
      ]
    );

    await conn.query('DELETE FROM invoice_validation_results WHERE invoice_id = ?', [invoiceId]);
    for (const check of validation.results) {
      await conn.query(
        `INSERT INTO invoice_validation_results
          (invoice_id, check_key, validation_name, status, expected_value, actual_value, explanation)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceId,
          check.check_key,
          check.validation_name,
          check.status,
          check.expected_value,
          check.actual_value,
          check.explanation,
        ]
      );
    }

    await writeAuditLog(conn, {
      invoiceId,
      eventType: 'INVOICE_EDITED',
      actor,
      summary: `Invoice fields updated (${Object.keys(changedFields).length} field change(s)${Array.isArray(body.line_items) ? `, ${currentLineItems.length} line item(s) saved` : ''}).`,
      details: {
        changed_fields: changedFields,
        line_items_updated: Array.isArray(body.line_items),
      },
    });

    await writeAuditLog(conn, {
      invoiceId,
      eventType: 'VALIDATION_COMPLETED',
      actor: 'validation-engine',
      summary: `Re-validation completed with status: ${validation.validation_status.toUpperCase()}.`,
      details: { validation_status: validation.validation_status },
    });

    if (dupResult.matches.length > 0) {
      await writeAuditLog(conn, {
        invoiceId,
        eventType: 'DUPLICATE_DETECTED',
        actor: 'duplicate-detector',
        summary: `Duplicate scan found ${dupResult.matches.length} matching invoice(s) (${dupResult.duplicate_status}).`,
        details: { matched_ids: dupResult.matches.map((m) => m.matched_invoice_id) },
      });
    }

    await conn.commit();
    const fullInvoice = await fetchFullInvoice(pool, invoiceId);
    res.json({ invoice: fullInvoice });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
}

export async function revalidateInvoice(req, res, next) {
  const invoiceId = parsePositiveInt(req.params.id, null);
  if (!invoiceId) {
    return res.status(400).json({ error: 'Invalid invoice ID', code: 'INVALID_ID' });
  }
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [invoiceId]);
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Invoice not found', code: 'NOT_FOUND' });
    }
    const existing = rows[0];
    const [itemRows] = await conn.query(
      'SELECT * FROM invoice_line_items WHERE invoice_id = ? ORDER BY line_order ASC',
      [invoiceId]
    );
    const validation = validateInvoice(serializeInvoiceRow(existing), itemRows.map(serializeLineItem));

    await conn.query('DELETE FROM invoice_validation_results WHERE invoice_id = ?', [invoiceId]);
    for (const check of validation.results) {
      await conn.query(
        `INSERT INTO invoice_validation_results
          (invoice_id, check_key, validation_name, status, expected_value, actual_value, explanation)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceId,
          check.check_key,
          check.validation_name,
          check.status,
          check.expected_value,
          check.actual_value,
          check.explanation,
        ]
      );
    }

    const nextStatus = deriveWorkflowStatus({
      currentStatus: existing.status,
      validationStatus: validation.validation_status,
      duplicateStatus: existing.duplicate_status,
      hasUncertain: safeJsonParse(existing.uncertain_fields_json, []).length > 0,
    });

    await conn.query(
      'UPDATE invoices SET validation_status = ?, status = ? WHERE id = ?',
      [validation.validation_status, nextStatus, invoiceId]
    );

    await writeAuditLog(conn, {
      invoiceId,
      eventType: 'VALIDATION_COMPLETED',
      actor: getAuthenticatedActor(req),
      summary: `Manual validation re-run finished: ${validation.validation_status.toUpperCase()}.`,
      details: { validation_status: validation.validation_status },
    });

    await conn.commit();
    res.json({ invoice: await fetchFullInvoice(pool, invoiceId) });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
}

export async function recheckDuplicates(req, res, next) {
  const invoiceId = parsePositiveInt(req.params.id, null);
  if (!invoiceId) {
    return res.status(400).json({ error: 'Invalid invoice ID', code: 'INVALID_ID' });
  }
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [invoiceId]);
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Invoice not found', code: 'NOT_FOUND' });
    }
    const existing = rows[0];
    const dupResult = await detectDuplicates(conn, existing, invoiceId);
    const nextStatus = deriveWorkflowStatus({
      currentStatus: existing.status,
      validationStatus: existing.validation_status,
      duplicateStatus: dupResult.duplicate_status,
      hasUncertain: safeJsonParse(existing.uncertain_fields_json, []).length > 0,
    });

    await conn.query(
      'UPDATE invoices SET duplicate_status = ?, duplicate_matches_json = ?, status = ? WHERE id = ?',
      [dupResult.duplicate_status, JSON.stringify(dupResult.matches), nextStatus, invoiceId]
    );

    await writeAuditLog(conn, {
      invoiceId,
      eventType: dupResult.matches.length > 0 ? 'DUPLICATE_DETECTED' : 'DUPLICATE_CHECK_CLEAR',
      actor: getAuthenticatedActor(req),
      summary:
        dupResult.matches.length > 0
          ? `Duplicate check found ${dupResult.matches.length} potential/exact match(es).`
          : 'Duplicate check completed with no matching invoices found.',
      details: {
        duplicate_status: dupResult.duplicate_status,
        matched_ids: dupResult.matches.map((m) => m.matched_invoice_id),
      },
    });

    await conn.commit();
    res.json({ invoice: await fetchFullInvoice(pool, invoiceId) });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
}

export async function approveInvoice(req, res, next) {
  const invoiceId = parsePositiveInt(req.params.id, null);
  if (!invoiceId) {
    return res.status(400).json({ error: 'Invalid invoice ID', code: 'INVALID_ID' });
  }

  const { warningsAcknowledged, duplicateReviewed, reviewNotes } = req.body || {};
  const reviewer = getAuthenticatedActor(req);
  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    // Lock the invoice row to enforce concurrency-safe approval checks
    const [rows] = await conn.query('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [invoiceId]);
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Invoice not found', code: 'NOT_FOUND' });
    }
    const existing = rows[0];
    if (existing.status === 'approved') {
      await conn.rollback();
      return res.status(409).json({
        error: 'Invoice is already approved',
        code: 'ALREADY_APPROVED',
      });
    }

    const [itemRows] = await conn.query(
      'SELECT * FROM invoice_line_items WHERE invoice_id = ? ORDER BY line_order ASC',
      [invoiceId]
    );
    const serialized = serializeInvoiceRow(existing);
    const validation = validateInvoice(serialized, itemRows.map(serializeLineItem));

    // Persist fresh validation state
    await conn.query('DELETE FROM invoice_validation_results WHERE invoice_id = ?', [invoiceId]);
    for (const check of validation.results) {
      await conn.query(
        `INSERT INTO invoice_validation_results
          (invoice_id, check_key, validation_name, status, expected_value, actual_value, explanation)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceId,
          check.check_key,
          check.validation_name,
          check.status,
          check.expected_value,
          check.actual_value,
          check.explanation,
        ]
      );
    }

    // Rule 1: Never allow approval while critical validation failures remain unresolved
    const failedChecks = validation.results.filter((r) => r.status === 'FAILED');
    if (failedChecks.length > 0) {
      await conn.rollback();
      return res.status(422).json({
        error: 'Approval blocked due to unresolved critical validation failures.',
        code: 'VALIDATION_FAILED',
        details: {
          failedChecks: failedChecks.map((c) => c.validation_name),
        },
      });
    }

    // Rule 2: Lock and check potential competing rows in MySQL for concurrency-safe duplicate prevention
    const dupResult = await detectDuplicates(conn, existing, invoiceId, { forUpdate: true });
    if (dupResult.has_exact_approved_conflict) {
      await conn.rollback();
      return res.status(409).json({
        error:
          'Approval blocked: an identical invoice (same vendor and invoice number or exact file) has already been approved for payment.',
        code: 'DUPLICATE_ALREADY_APPROVED',
        details: { matches: dupResult.matches.filter((m) => m.existing_status === 'approved') },
      });
    }

    // Rule 3: Suspected duplicates require explicit clerk review confirmation and note
    if (dupResult.matches.length > 0 && (!duplicateReviewed || !String(reviewNotes || '').trim())) {
      await conn.rollback();
      return res.status(422).json({
        error:
          'Approval blocked: confirm duplicate review and provide a review note explaining why this invoice is not a duplicate payment.',
        code: 'DUPLICATE_REVIEW_REQUIRED',
        details: { duplicateStatus: dupResult.duplicate_status, matchCount: dupResult.matches.length },
      });
    }

    // Rule 4: Warnings require explicit acknowledgement
    const warningChecks = validation.results.filter((r) => r.status === 'WARNING');
    if (warningChecks.length > 0 && !warningsAcknowledged) {
      await conn.rollback();
      return res.status(422).json({
        error:
          'Approval blocked: please acknowledge all validation warnings before approving this invoice.',
        code: 'WARNINGS_ACK_REQUIRED',
        details: { warningChecks: warningChecks.map((c) => c.validation_name) },
      });
    }

    const noteText = reviewNotes ? String(reviewNotes).trim().slice(0, 2000) : existing.review_notes;
    await conn.query(
      `UPDATE invoices SET
        status = 'approved',
        validation_status = ?,
        duplicate_status = ?,
        duplicate_matches_json = ?,
        warnings_acknowledged = ?,
        duplicate_reviewed = ?,
        review_notes = ?,
        reviewed_by = ?,
        reviewed_at = NOW()
       WHERE id = ?`,
      [
        validation.validation_status,
        dupResult.duplicate_status,
        JSON.stringify(dupResult.matches),
        warningsAcknowledged ? 1 : 0,
        duplicateReviewed ? 1 : 0,
        noteText,
        reviewer,
        invoiceId,
      ]
    );

    await writeAuditLog(conn, {
      invoiceId,
      eventType: 'INVOICE_APPROVED',
      actor: reviewer,
      summary: `Invoice ${existing.invoice_number || `#${invoiceId}`} approved for payment by ${reviewer}.`,
      details: {
        vendor_name: existing.vendor_name,
        grand_total: toNullableNumber(existing.grand_total),
        currency: existing.currency,
        warnings_acknowledged: Boolean(warningsAcknowledged),
        duplicate_reviewed: Boolean(duplicateReviewed),
        review_notes: noteText || null,
      },
    });

    await conn.commit();
    res.json({ invoice: await fetchFullInvoice(pool, invoiceId) });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
}

export async function rejectInvoice(req, res, next) {
  const invoiceId = parsePositiveInt(req.params.id, null);
  if (!invoiceId) {
    return res.status(400).json({ error: 'Invalid invoice ID', code: 'INVALID_ID' });
  }

  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!reason) {
    return res.status(400).json({
      error: 'A rejection reason is required.',
      code: 'REASON_REQUIRED',
    });
  }

  const reviewer = getAuthenticatedActor(req);
  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [invoiceId]);
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Invoice not found', code: 'NOT_FOUND' });
    }
    const existing = rows[0];
    if (existing.status === 'approved') {
      await conn.rollback();
      return res.status(409).json({
        error: 'Approved invoices cannot be rejected directly.',
        code: 'INVOICE_LOCKED',
      });
    }

    await conn.query(
      `UPDATE invoices SET
        status = 'rejected',
        review_notes = ?,
        reviewed_by = ?,
        reviewed_at = NOW()
       WHERE id = ?`,
      [reason.slice(0, 2000), reviewer, invoiceId]
    );

    await writeAuditLog(conn, {
      invoiceId,
      eventType: 'INVOICE_REJECTED',
      actor: reviewer,
      summary: `Invoice ${existing.invoice_number || `#${invoiceId}`} rejected by ${reviewer}: ${reason.slice(0, 200)}`,
      details: { reason },
    });

    await conn.commit();
    res.json({ invoice: await fetchFullInvoice(pool, invoiceId) });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
}

export async function markManualReview(req, res, next) {
  const invoiceId = parsePositiveInt(req.params.id, null);
  if (!invoiceId) {
    return res.status(400).json({ error: 'Invalid invoice ID', code: 'INVALID_ID' });
  }
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  const reviewer = getAuthenticatedActor(req);
  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [invoiceId]);
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Invoice not found', code: 'NOT_FOUND' });
    }
    const existing = rows[0];
    if (existing.status === 'approved') {
      await conn.rollback();
      return res.status(409).json({
        error: 'Approved invoices cannot be moved back to manual review.',
        code: 'INVOICE_LOCKED',
      });
    }

    await conn.query(
      `UPDATE invoices SET
        status = 'manual_review',
        review_notes = COALESCE(NULLIF(?, ''), review_notes),
        reviewed_by = ?,
        reviewed_at = NOW()
       WHERE id = ?`,
      [note.slice(0, 2000), reviewer, invoiceId]
    );

    await writeAuditLog(conn, {
      invoiceId,
      eventType: 'MARKED_FOR_MANUAL_REVIEW',
      actor: reviewer,
      summary: `Invoice ${existing.invoice_number || `#${invoiceId}`} marked for manual review by ${reviewer}.`,
      details: note ? { note } : null,
    });

    await conn.commit();
    res.json({ invoice: await fetchFullInvoice(pool, invoiceId) });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
}

export async function getAuditLogs(req, res, next) {
  try {
    const pool = getPool();
    const page = parsePositiveInt(req.query.page, 1);
    const limit = Math.min(parsePositiveInt(req.query.limit, 25), 100);
    const offset = (page - 1) * limit;

    const eventType = typeof req.query.eventType === 'string' ? req.query.eventType.trim() : '';
    const invoiceId = req.query.invoiceId ? parsePositiveInt(req.query.invoiceId, null) : null;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const conditions = [];
    const params = [];

    if (eventType && eventType !== 'all') {
      conditions.push('a.event_type = ?');
      params.push(eventType);
    }
    if (invoiceId) {
      conditions.push('a.invoice_id = ?');
      params.push(invoiceId);
    }
    if (search) {
      const like = `%${search}%`;
      conditions.push(
        '(a.summary LIKE ? OR a.actor LIKE ? OR i.invoice_number LIKE ? OR i.vendor_name LIKE ?)'
      );
      params.push(like, like, like, like);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [[countRow]] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM audit_logs a
       LEFT JOIN invoices i ON i.id = a.invoice_id
       ${whereSql}`,
      params
    );

    const [rows] = await pool.query(
      `SELECT
        a.id,
        a.invoice_id,
        a.event_type,
        a.actor,
        a.summary,
        a.details_json,
        a.created_at,
        i.invoice_number,
        i.vendor_name
       FROM audit_logs a
       LEFT JOIN invoices i ON i.id = a.invoice_id
       ${whereSql}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const total = Number(countRow.total || 0);
    res.json({
      items: rows.map((r) => ({
        id: Number(r.id),
        invoice_id: r.invoice_id ? Number(r.invoice_id) : null,
        event_type: r.event_type,
        actor: r.actor,
        summary: r.summary,
        details: safeJsonParse(r.details_json, null),
        created_at: r.created_at,
        invoice_number: r.invoice_number,
        vendor_name: r.vendor_name,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
}
