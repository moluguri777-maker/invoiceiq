import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  resolveUploadPath,
  verifyUploadedFileSignature,
} from '../middleware/uploadMiddleware.js';
import { detectDuplicates } from '../services/duplicateDetectionService.js';
import { validateInvoice } from '../services/validationService.js';
import {
  canonicalInvoiceNumber,
  dateDiffDays,
  levenshteinDistance,
  normalizeCurrency,
  normalizeInvoiceNumber,
  normalizeVendorName,
  toNullableIsoDate,
  toNullableNumber,
} from '../utils/invoiceNormalizer.js';

function createStubDb(rows) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return [rows];
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Invoice Normalizer Tests
// ---------------------------------------------------------------------------

test('normalizeVendorName strips legal suffixes, punctuation, and normalizes ampersands', () => {
  assert.equal(normalizeVendorName('Thames Valley Roads Ltd.'), 'thames valley roads');
  assert.equal(normalizeVendorName('The Thames Valley Roads, LLC'), 'thames valley roads');
  assert.equal(normalizeVendorName('Smith & Jones Services Inc'), 'smith and jones services');
  assert.equal(normalizeVendorName(''), '');
  assert.equal(normalizeVendorName(null), '');
});

test('normalizeInvoiceNumber and canonicalInvoiceNumber handle delimiters and segment leading zeros', () => {
  assert.equal(normalizeInvoiceNumber('INV-2026 / 0042'), 'INV20260042');
  assert.equal(canonicalInvoiceNumber('INV-2026-0042'), 'INV202642');
  assert.equal(canonicalInvoiceNumber('INV-2026-42'), 'INV202642');
  assert.equal(canonicalInvoiceNumber('INV-00042'), 'INV42');
  assert.equal(canonicalInvoiceNumber('INV-42'), 'INV42');
  assert.equal(canonicalInvoiceNumber('000123'), '123');
});

test('levenshteinDistance computes accurate edit distances', () => {
  assert.equal(levenshteinDistance('INV10042', 'INV10042'), 0);
  assert.equal(levenshteinDistance('INV10042', 'INV10043'), 1);
  assert.equal(levenshteinDistance('ABC', 'XYZ'), 3);
  assert.equal(levenshteinDistance('', 'AB'), 2);
});

test('toNullableNumber parses valid numbers, currency strings, and accounting negatives without inventing defaults', () => {
  assert.equal(toNullableNumber(1250.5), 1250.5);
  assert.equal(toNullableNumber('£1,250.50'), 1250.5);
  assert.equal(toNullableNumber('(50.00)'), -50);
  assert.equal(toNullableNumber('20%'), 20);
  assert.equal(toNullableNumber(''), null);
  assert.equal(toNullableNumber(null), null);
  assert.equal(toNullableNumber(undefined), null);
  assert.equal(toNullableNumber('N/A'), null);
  assert.equal(toNullableNumber('--10'), null);
  assert.equal(toNullableNumber(Number.NaN), null);
});

test('toNullableIsoDate validates real calendar dates including leap years', () => {
  assert.equal(toNullableIsoDate('2024-02-29'), '2024-02-29');
  assert.equal(toNullableIsoDate('2026-02-29'), null);
  assert.equal(toNullableIsoDate('2026-13-01'), null);
  assert.equal(toNullableIsoDate('15/11/2026'), null);
  assert.equal(toNullableIsoDate(null), null);
});

test('normalizeCurrency handles ISO codes and symbols', () => {
  assert.equal(normalizeCurrency('gbp'), 'GBP');
  assert.equal(normalizeCurrency('£'), 'GBP');
  assert.equal(normalizeCurrency('$'), 'USD');
  assert.equal(normalizeCurrency('€'), 'EUR');
  assert.equal(normalizeCurrency('ZZ'), null);
});

test('dateDiffDays computes absolute day difference', () => {
  assert.equal(dateDiffDays('2026-11-01', '2026-11-16'), 15);
  assert.equal(dateDiffDays('2026-11-16', '2026-11-01'), 15);
  assert.equal(dateDiffDays('2026-11-01', null), null);
});

// ---------------------------------------------------------------------------
// 2. Deterministic Financial Validation Engine Tests
// ---------------------------------------------------------------------------

test('validateInvoice passes all 10 checks for a valid multi-line council invoice', () => {
  const inputInvoice = {
    vendor_name: 'Thames Valley Roads Ltd',
    invoice_number: 'TVR-2026-0842',
    invoice_date: '2026-11-15',
    due_date: '2026-12-15',
    currency: 'GBP',
    subtotal: 1600,
    total_tax: 320,
    discount: 50,
    grand_total: 1870,
    amount_due: 1870,
  };
  const lineItems = [
    { quantity: 10, unit_price: 120, line_total: 1200 },
    { quantity: 5, unit_price: 80, line_total: 400 },
  ];

  const snapshot = JSON.stringify({ inputInvoice, lineItems });
  const res = validateInvoice(inputInvoice, lineItems);

  assert.equal(res.validation_status, 'passed');
  assert.equal(res.results.length, 10);
  assert.ok(res.results.every((r) => r.status === 'PASSED'));
  // Ensure validator never mutates input invoice values
  assert.equal(JSON.stringify({ inputInvoice, lineItems }), snapshot);
});

test('validateInvoice handles IEEE-754 exact ±0.02 rounding tolerance cleanly', () => {
  const within = validateInvoice(
    {
      vendor_name: 'Civic Grounds Ltd',
      invoice_number: 'CG-100',
      invoice_date: '2026-11-01',
      due_date: '2026-11-30',
      currency: 'GBP',
      subtotal: '100.01',
      total_tax: '0.00',
      discount: null,
      grand_total: '100.03', // exact +0.02 difference (IEEE-754 float diff is 0.020000000000003126)
      amount_due: '100.03',
    },
    [{ quantity: '1', unit_price: '100.01', line_total: '100.01' }]
  );
  assert.equal(within.results.find((r) => r.check_key === 'totals_reconciliation').status, 'PASSED');

  const outside = validateInvoice(
    {
      vendor_name: 'Civic Grounds Ltd',
      invoice_number: 'CG-101',
      invoice_date: '2026-11-01',
      due_date: '2026-11-30',
      currency: 'GBP',
      subtotal: '100.00',
      total_tax: '0.00',
      discount: null,
      grand_total: '100.03', // +0.03 exceeds ±0.02 tolerance
      amount_due: '100.03',
    },
    [{ quantity: '1', unit_price: '100.00', line_total: '100.00' }]
  );
  assert.equal(outside.results.find((r) => r.check_key === 'totals_reconciliation').status, 'FAILED');
});

test('validateInvoice flags missing required fields, bad date order, and arithmetic mismatches', () => {
  const res = validateInvoice(
    {
      vendor_name: '',
      invoice_number: null,
      invoice_date: '2026-12-10',
      due_date: '2026-12-01',
      currency: null,
      subtotal: 350,
      total_tax: 70,
      discount: 0,
      grand_total: 450,
      amount_due: 490,
    },
    [{ quantity: 3, unit_price: 100, line_total: 350 }]
  );

  assert.equal(res.validation_status, 'failed');
  const byKey = Object.fromEntries(res.results.map((r) => [r.check_key, r.status]));
  assert.equal(byKey.vendor_name_exists, 'FAILED');
  assert.equal(byKey.invoice_number_exists, 'FAILED');
  assert.equal(byKey.due_date_after_invoice_date, 'FAILED');
  assert.equal(byKey.currency_identified, 'WARNING');
  assert.equal(byKey.line_item_calculations, 'FAILED');
  assert.equal(byKey.line_items_sum_matches_subtotal, 'PASSED');
  assert.equal(byKey.totals_reconciliation, 'FAILED');
  assert.equal(byKey.amount_due_consistency, 'FAILED');
});

test('validateInvoice warns on tax-inclusive line items and partial amount due', () => {
  const res = validateInvoice(
    {
      vendor_name: 'Metro Cleaning Co',
      invoice_number: 'MC-2026-09',
      invoice_date: '2026-11-01',
      due_date: '2026-12-01',
      currency: 'GBP',
      subtotal: 120,
      total_tax: 0,
      discount: 0,
      grand_total: 120,
      amount_due: 60, // partial deposit already paid
    },
    [{ quantity: 2, unit_price: 50, tax_rate: 20, tax_amount: 20, line_total: 120 }]
  );

  assert.equal(res.validation_status, 'warning');
  const byKey = Object.fromEntries(res.results.map((r) => [r.check_key, r.status]));
  assert.equal(byKey.line_item_calculations, 'WARNING');
  assert.equal(byKey.amount_due_consistency, 'WARNING');
});

test('validateInvoice reports NOT_VERIFIABLE when optional data is absent', () => {
  const res = validateInvoice(
    {
      vendor_name: 'Park Maintenance',
      invoice_number: 'PM-1',
      invoice_date: '2026-11-01',
      due_date: null,
      currency: 'GBP',
      subtotal: null,
      total_tax: null,
      discount: null,
      grand_total: 500,
      amount_due: null,
    },
    []
  );

  const byKey = Object.fromEntries(res.results.map((r) => [r.check_key, r.status]));
  assert.equal(byKey.due_date_valid, 'NOT_VERIFIABLE');
  assert.equal(byKey.due_date_after_invoice_date, 'NOT_VERIFIABLE');
  assert.equal(byKey.line_item_calculations, 'NOT_VERIFIABLE');
  assert.equal(byKey.line_items_sum_matches_subtotal, 'NOT_VERIFIABLE');
  assert.equal(byKey.totals_reconciliation, 'NOT_VERIFIABLE');
  assert.equal(byKey.amount_due_consistency, 'NOT_VERIFIABLE');
});

// ---------------------------------------------------------------------------
// 3. Duplicate Detection Service Tests (Stubbed DB Executor)
// ---------------------------------------------------------------------------

test('detectDuplicates identifies exact duplicate and flags already-approved conflict with FOR UPDATE lock', async () => {
  const stub = createStubDb([
    {
      id: 42,
      vendor_name: 'Thames Valley Roads Limited',
      normalized_vendor_name: 'thames valley roads',
      invoice_number: 'TVR 2026/0842',
      normalized_invoice_number: 'TVR20260842',
      invoice_date: '2026-11-15',
      grand_total: '1870.00',
      currency: 'GBP',
      status: 'approved',
      file_sha256: 'otherhash',
    },
  ]);

  const result = await detectDuplicates(
    stub,
    {
      vendor_name: 'Thames Valley Roads Ltd',
      invoice_number: 'TVR-2026-0842',
      invoice_date: '2026-11-15',
      grand_total: 1870,
      file_sha256: 'newhash',
    },
    99,
    { forUpdate: true }
  );

  assert.equal(result.duplicate_status, 'exact_duplicate');
  assert.equal(result.has_exact_approved_conflict, true);
  assert.equal(result.matches[0].match_type, 'EXACT_DUPLICATE');
  assert.match(stub.calls[0].sql, /FOR UPDATE$/);
  assert.ok(!stub.calls[0].sql.includes('Thames Valley'));
  assert.ok(stub.calls[0].params.includes('thames valley roads'));
  assert.ok(stub.calls[0].params.includes(99));
});

test('detectDuplicates detects exact SHA-256 file hash even with different vendor name', async () => {
  const stub = createStubDb([
    {
      id: 12,
      vendor_name: 'Other Supplier',
      normalized_vendor_name: 'other supplier',
      invoice_number: 'OS-1',
      normalized_invoice_number: 'OS1',
      invoice_date: '2026-10-01',
      grand_total: '500.00',
      currency: 'GBP',
      status: 'pending_verification',
      file_sha256: 'abc123sha',
    },
  ]);

  const res = await detectDuplicates(stub, {
    vendor_name: null,
    invoice_number: null,
    file_sha256: 'abc123sha',
  });

  assert.equal(res.duplicate_status, 'exact_duplicate');
  assert.equal(res.matches[0].match_type, 'EXACT_FILE_HASH');
  assert.equal(res.has_exact_approved_conflict, false);
});

test('detectDuplicates flags zero-padded invoice numbers as SIMILAR_INVOICE_NUMBER and avoids false positive on sequential invoices', async () => {
  const stub = createStubDb([
    {
      id: 7,
      vendor_name: 'City IT Ltd',
      normalized_vendor_name: 'city it',
      invoice_number: 'INV-2026-0042',
      normalized_invoice_number: 'INV20260042',
      invoice_date: '2026-11-01',
      grand_total: '900.00',
      currency: 'GBP',
      status: 'pending_verification',
      file_sha256: 'hash1',
    },
  ]);

  const zeroPad = await detectDuplicates(stub, {
    vendor_name: 'City IT LLC',
    invoice_number: 'INV-2026-42',
    invoice_date: '2026-11-05',
    grand_total: 900,
    file_sha256: 'hash2',
  });
  assert.equal(zeroPad.duplicate_status, 'potential_duplicate');
  assert.equal(zeroPad.matches[0].match_type, 'SIMILAR_INVOICE_NUMBER');

  const sequential = await detectDuplicates(stub, {
    vendor_name: 'City IT LLC',
    invoice_number: 'INV-2026-0043',
    invoice_date: '2026-11-05',
    grand_total: 1250, // different amount -> should NOT falsely flag sequential invoice!
    file_sha256: 'hash3',
  });
  assert.equal(sequential.duplicate_status, 'clear');
  assert.equal(sequential.matches.length, 0);

  const ocrTypo = await detectDuplicates(stub, {
    vendor_name: 'City IT LLC',
    invoice_number: 'INV-2026-004Z',
    invoice_date: '2026-11-04',
    grand_total: 900, // matching amount + close date + 1-char OCR typo -> SHOULD flag
    file_sha256: 'hash4',
  });
  assert.equal(ocrTypo.duplicate_status, 'potential_duplicate');
  assert.equal(ocrTypo.matches[0].match_type, 'SIMILAR_INVOICE_NUMBER');
});

test('detectDuplicates flags same vendor & amount within 30 days but clears after 60 days', async () => {
  const stub = createStubDb([
    {
      id: 21,
      vendor_name: 'Green Parks Ltd',
      normalized_vendor_name: 'green parks',
      invoice_number: 'GP-100',
      normalized_invoice_number: 'GP100',
      invoice_date: '2026-10-01',
      grand_total: '750.00',
      currency: 'GBP',
      status: 'approved',
      file_sha256: 'h1',
    },
  ]);

  const close = await detectDuplicates(stub, {
    vendor_name: 'Green Parks Ltd',
    invoice_number: 'GP-299',
    invoice_date: '2026-10-20',
    grand_total: 750,
    file_sha256: 'h2',
  });
  assert.equal(close.duplicate_status, 'potential_duplicate');
  assert.equal(close.matches[0].match_type, 'SAME_VENDOR_AMOUNT_DATE_PROXIMITY');

  const far = await detectDuplicates(stub, {
    vendor_name: 'Green Parks Ltd',
    invoice_number: 'GP-500',
    invoice_date: '2026-12-01',
    grand_total: 750,
    file_sha256: 'h3',
  });
  assert.equal(far.duplicate_status, 'clear');
});

// ---------------------------------------------------------------------------
// 4. Upload Security Helper Tests
// ---------------------------------------------------------------------------

test('resolveUploadPath blocks path traversal attempts', () => {
  assert.equal(resolveUploadPath('../server.js'), null);
  assert.equal(resolveUploadPath('../../etc/passwd'), null);
  assert.equal(resolveUploadPath('sub/file.pdf'), null);
  assert.equal(resolveUploadPath(''), null);
  const valid = resolveUploadPath('550e8400-e29b-41d4-a716-446655440000.pdf');
  assert.ok(valid && valid.endsWith('550e8400-e29b-41d4-a716-446655440000.pdf'));
});

test('verifyUploadedFileSignature validates real PDF/PNG/JPEG magic bytes and rejects spoofed files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoiceiq-sig-'));
  try {
    const validPdf = path.join(dir, 'ok.pdf');
    fs.writeFileSync(validPdf, '%PDF-1.4\n1 0 obj\n<<>>\nendobj');
    assert.equal(await verifyUploadedFileSignature(validPdf, 'application/pdf'), true);

    const fakePdf = path.join(dir, 'fake.pdf');
    fs.writeFileSync(fakePdf, 'not really a pdf document');
    assert.equal(await verifyUploadedFileSignature(fakePdf, 'application/pdf'), false);

    const validPng = path.join(dir, 'ok.png');
    fs.writeFileSync(validPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]));
    assert.equal(await verifyUploadedFileSignature(validPng, 'image/png'), true);

    const validJpg = path.join(dir, 'ok.jpg');
    fs.writeFileSync(validJpg, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]));
    assert.equal(await verifyUploadedFileSignature(validJpg, 'image/jpeg'), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
