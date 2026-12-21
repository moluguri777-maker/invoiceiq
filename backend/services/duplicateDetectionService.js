import {
  canonicalInvoiceNumber,
  dateDiffDays,
  levenshteinDistance,
  normalizeInvoiceNumber,
  normalizeVendorName,
  toNullableNumber,
} from '../utils/invoiceNormalizer.js';

const DATE_PROXIMITY_DAYS = 30;
const AMOUNT_TOLERANCE_CENTS = 2;

function amountsMatch(a, b) {
  if (a === null || b === null) return false;
  return Math.abs(Math.round(a * 100) - Math.round(b * 100)) <= AMOUNT_TOLERANCE_CENTS;
}

/**
 * Checks an incoming invoice against existing MySQL records.
 * Uses an active DB connection (or pool) so it can participate in transactions.
 * Pass { forUpdate: true } inside approval transactions for concurrency-safe locking.
 */
export async function detectDuplicates(
  executor,
  invoice,
  excludeInvoiceId = null,
  options = {}
) {
  const { forUpdate = false } = options;
  const normVendor =
    invoice.normalized_vendor_name || normalizeVendorName(invoice.vendor_name || '');
  const normInvNum =
    invoice.normalized_invoice_number || normalizeInvoiceNumber(invoice.invoice_number || '');
  const canonInvNum = canonicalInvoiceNumber(invoice.invoice_number || '');
  const fileHash = invoice.file_sha256 || null;
  const grandTotal = toNullableNumber(invoice.grand_total);
  const invoiceDate = invoice.invoice_date || null;

  const whereClauses = [];
  const params = [];

  if (fileHash) {
    whereClauses.push('file_sha256 = ?');
    params.push(fileHash);
  }
  if (normVendor) {
    whereClauses.push('normalized_vendor_name = ?');
    params.push(normVendor);
  }
  if (normInvNum) {
    whereClauses.push('normalized_invoice_number = ?');
    params.push(normInvNum);
  }

  if (whereClauses.length === 0) {
    return {
      duplicate_status: 'clear',
      matches: [],
      has_exact_approved_conflict: false,
    };
  }

  let sql = `
    SELECT
      id,
      vendor_name,
      normalized_vendor_name,
      invoice_number,
      normalized_invoice_number,
      invoice_date,
      grand_total,
      currency,
      status,
      file_sha256,
      created_at
    FROM invoices
    WHERE (${whereClauses.join(' OR ')})
      AND status != 'rejected'
  `;

  if (excludeInvoiceId !== null && excludeInvoiceId !== undefined) {
    sql += ' AND id != ?';
    params.push(excludeInvoiceId);
  }

  sql += ' ORDER BY created_at DESC LIMIT 200';
  if (forUpdate) {
    sql += ' FOR UPDATE';
  }

  const [candidates] = await executor.query(sql, params);
  const matches = [];
  let hasExact = false;
  let hasExactApprovedConflict = false;

  for (const row of candidates) {
    const rowAmount = toNullableNumber(row.grand_total);
    const sameFile = Boolean(fileHash && row.file_sha256 && row.file_sha256 === fileHash);
    const sameVendor = Boolean(
      normVendor && row.normalized_vendor_name && row.normalized_vendor_name === normVendor
    );
    const sameInvNum = Boolean(
      normInvNum &&
        row.normalized_invoice_number &&
        row.normalized_invoice_number === normInvNum
    );
    const rowCanon = canonicalInvoiceNumber(row.invoice_number || '');
    const sameCanonInvNum = Boolean(canonInvNum && rowCanon && canonInvNum === rowCanon);
    const amountMatches = amountsMatch(grandTotal, rowAmount);
    const daysApart =
      invoiceDate && row.invoice_date ? dateDiffDays(invoiceDate, row.invoice_date) : null;

    // 1. Exact duplicate: same file binary OR same vendor + same normalized invoice number
    if (sameVendor && sameInvNum) {
      hasExact = true;
      if (row.status === 'approved') hasExactApprovedConflict = true;
      matches.push({
        matched_invoice_id: row.id,
        match_type: 'EXACT_DUPLICATE',
        severity: 'CRITICAL',
        vendor_name: row.vendor_name,
        invoice_number: row.invoice_number,
        invoice_date: row.invoice_date,
        grand_total: rowAmount,
        currency: row.currency,
        existing_status: row.status,
        reason: sameFile
          ? 'Exact same file content, normalized vendor name, and normalized invoice number.'
          : 'Identical normalized vendor name and invoice number already exist in the system.',
      });
      continue;
    }

    if (sameFile) {
      hasExact = true;
      if (row.status === 'approved') hasExactApprovedConflict = true;
      matches.push({
        matched_invoice_id: row.id,
        match_type: 'EXACT_FILE_HASH',
        severity: 'CRITICAL',
        vendor_name: row.vendor_name,
        invoice_number: row.invoice_number,
        invoice_date: row.invoice_date,
        grand_total: rowAmount,
        currency: row.currency,
        existing_status: row.status,
        reason: 'This exact PDF or image file (SHA-256 checksum) was previously uploaded.',
      });
      continue;
    }

    // 2. Similar invoice number for the same vendor (zero-padding or likely typo)
    if (sameVendor && normInvNum && row.normalized_invoice_number) {
      const dist = levenshteinDistance(normInvNum, row.normalized_invoice_number);
      const minLen = Math.min(normInvNum.length, row.normalized_invoice_number.length);
      const maxLen = Math.max(normInvNum.length, row.normalized_invoice_number.length);
      const isCloseInTime = daysApart === null || daysApart <= 45;
      const isLikelyTypo =
        sameCanonInvNum ||
        (minLen >= 6 && dist <= 2 && dist / maxLen <= 0.25 && isCloseInTime);

      if (isLikelyTypo && (sameCanonInvNum || amountMatches)) {
        matches.push({
          matched_invoice_id: row.id,
          match_type: 'SIMILAR_INVOICE_NUMBER',
          severity: 'WARNING',
          vendor_name: row.vendor_name,
          invoice_number: row.invoice_number,
          invoice_date: row.invoice_date,
          grand_total: rowAmount,
          currency: row.currency,
          existing_status: row.status,
          reason: sameCanonInvNum
            ? 'Invoice number differs only by punctuation or leading zeros for the same vendor.'
            : `Very similar invoice number (edit distance ${dist}) for the same vendor with matching amount.`,
        });
        continue;
      }
    }

    // 3. Same vendor, same amount, within suspiciously close date window (<= 30 days)
    if (
      sameVendor &&
      amountMatches &&
      daysApart !== null &&
      daysApart <= DATE_PROXIMITY_DAYS
    ) {
      matches.push({
        matched_invoice_id: row.id,
        match_type: 'SAME_VENDOR_AMOUNT_DATE_PROXIMITY',
        severity: 'WARNING',
        vendor_name: row.vendor_name,
        invoice_number: row.invoice_number,
        invoice_date: row.invoice_date,
        grand_total: rowAmount,
        currency: row.currency,
        existing_status: row.status,
        reason: `Same vendor and identical grand total within ${daysApart} day(s) of invoice #${row.invoice_number || row.id}.`,
      });
    }
  }

  let duplicateStatus = 'clear';
  if (hasExact) duplicateStatus = 'exact_duplicate';
  else if (matches.length > 0) duplicateStatus = 'potential_duplicate';

  return {
    duplicate_status: duplicateStatus,
    matches,
    has_exact_approved_conflict: hasExactApprovedConflict,
  };
}
