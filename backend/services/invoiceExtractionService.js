import fs from 'fs';
import { PDFParse } from 'pdf-parse';
import { extractInvoiceWithGemini } from './geminiService.js';
import {
  normalizeCurrency,
  normalizeInvoiceNumber,
  normalizeVendorName,
  toNullableIsoDate,
  toNullableNumber,
} from '../utils/invoiceNormalizer.js';

function toCleanString(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return String(value).trim() || null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Attempts to read embedded text from a PDF using pdf-parse v2.
 * Never fails extraction if the PDF is scanned or image-only.
 */
async function extractPdfTextLayer(buffer) {
  let parser = null;
  try {
    parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    const text = typeof result?.text === 'string' ? result.text.trim() : '';
    return text;
  } catch {
    return '';
  } finally {
    if (parser && typeof parser.destroy === 'function') {
      await parser.destroy().catch(() => {});
    }
  }
}

/**
 * Orchestrates document inspection, Gemini multimodal extraction,
 * and strict normalization without silently mutating financial amounts.
 */
export async function processInvoiceDocument({ filePath, mimeType, originalFilename }) {
  const buffer = await fs.promises.readFile(filePath);
  let supplementaryText = '';
  let documentType = 'scanned_image';

  if (mimeType === 'application/pdf') {
    supplementaryText = await extractPdfTextLayer(buffer);
    // Treat PDFs with meaningful text content (>80 non-whitespace chars) as digital PDFs;
    // otherwise treat as scanned PDFs. Both are sent directly to Gemini visually.
    const compactLen = supplementaryText.replace(/\s+/g, '').length;
    documentType = compactLen >= 80 ? 'digital_pdf' : 'scanned_pdf';
  }

  const { parsed, modelUsed } = await extractInvoiceWithGemini({
    buffer,
    mimeType,
    originalFilename,
    supplementaryText,
  });

  const vendorName = toCleanString(parsed.vendor_name);
  const invoiceNumber = toCleanString(parsed.invoice_number);

  const lineItems = Array.isArray(parsed.line_items)
    ? parsed.line_items.map((item, idx) => ({
        line_order: idx + 1,
        description: toCleanString(item?.description),
        quantity: toNullableNumber(item?.quantity),
        unit_price: toNullableNumber(item?.unit_price),
        tax_rate: toNullableNumber(item?.tax_rate),
        tax_amount: toNullableNumber(item?.tax_amount),
        line_total: toNullableNumber(item?.line_total),
        is_uncertain: Boolean(item?.is_uncertain),
        uncertainty_note: toCleanString(item?.uncertainty_note),
      }))
    : [];

  const uncertainFields = Array.isArray(parsed.uncertain_fields)
    ? parsed.uncertain_fields
        .filter((f) => f && typeof f.field === 'string')
        .map((f) => ({
          field: f.field.trim(),
          reason: toCleanString(f.reason) || 'Field flagged as uncertain during extraction.',
          supporting_text: toCleanString(f.supporting_text),
        }))
    : [];

  const evidenceMap = {};
  if (Array.isArray(parsed.evidence)) {
    for (const entry of parsed.evidence) {
      if (entry && typeof entry.field === 'string' && typeof entry.snippet === 'string') {
        const key = entry.field.trim();
        const snippet = entry.snippet.trim();
        if (key && snippet) {
          evidenceMap[key] = snippet;
        }
      }
    }
  }

  const normalized = {
    document_type: documentType,
    vendor_name: vendorName,
    normalized_vendor_name: normalizeVendorName(vendorName) || null,
    vendor_address: toCleanString(parsed.vendor_address),
    vendor_email: toCleanString(parsed.vendor_email),
    vendor_phone: toCleanString(parsed.vendor_phone),
    invoice_number: invoiceNumber,
    normalized_invoice_number: normalizeInvoiceNumber(invoiceNumber) || null,
    invoice_date: toNullableIsoDate(parsed.invoice_date),
    due_date: toNullableIsoDate(parsed.due_date),
    purchase_order_number: toCleanString(parsed.purchase_order_number),
    currency: normalizeCurrency(parsed.currency),
    subtotal: toNullableNumber(parsed.subtotal),
    total_tax: toNullableNumber(parsed.total_tax),
    discount: toNullableNumber(parsed.discount),
    grand_total: toNullableNumber(parsed.grand_total),
    amount_due: toNullableNumber(parsed.amount_due),
    line_items: lineItems,
    uncertain_fields: uncertainFields,
    evidence: evidenceMap,
    extraction_notes: toCleanString(parsed.extraction_notes),
    raw_extraction: parsed,
    model_used: modelUsed,
  };

  // Preserve raw unparseable date strings in uncertain_fields so the clerk sees them
  if (parsed.invoice_date && !normalized.invoice_date) {
    normalized.uncertain_fields.push({
      field: 'invoice_date',
      reason: 'Extracted invoice date was not a valid YYYY-MM-DD calendar date.',
      supporting_text: String(parsed.invoice_date),
    });
  }
  if (parsed.due_date && !normalized.due_date) {
    normalized.uncertain_fields.push({
      field: 'due_date',
      reason: 'Extracted due date was not a valid YYYY-MM-DD calendar date.',
      supporting_text: String(parsed.due_date),
    });
  }

  return normalized;
}
