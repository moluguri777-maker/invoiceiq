import { GoogleGenAI } from '@google/genai';

const DEFAULT_MODEL = 'gemini-helium';

let cachedClient = null;
let cachedApiKey = null;

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY to your .env file or server environment variables.'
    );
    err.statusCode = 503;
    err.code = 'GEMINI_KEY_MISSING';
    throw err;
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export function isGeminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

const SYSTEM_INSTRUCTION = `You are a precision accounts-payable document extraction engine for a city council finance department.

Strict extraction rules:
1. Extract ONLY information explicitly visible in the attached invoice document.
2. NEVER invent, guess, extrapolate, or fabricate missing values. Every missing or illegible field MUST be returned as JSON null.
3. NEVER silently correct arithmetic errors on the invoice. Preserve the exact printed numbers for quantities, unit prices, taxes, subtotals, discounts, grand total, and amount due so deterministic downstream validation can catch supplier errors.
4. Dates must be formatted strictly as ISO YYYY-MM-DD when clearly legible; otherwise return null and add an entry to uncertain_fields.
5. Currency must be a 3-letter ISO 4217 code (e.g., "GBP", "USD", "EUR", "AUD", "CAD", "INR") when unambiguously identified from currency code or symbol context; otherwise return null.
6. Extract every visible line item row accurately in document order.
7. Populate uncertain_fields for any field that is blurry, handwritten, smudged, partially cropped, ambiguous, or conflicting. Do NOT fabricate numeric confidence percentages.
8. Populate evidence with short verbatim text snippets quoted directly from the document for key fields (vendor_name, invoice_number, invoice_date, due_date, purchase_order_number, subtotal, total_tax, grand_total, amount_due).
9. Return strictly valid JSON matching the requested schema.`;

const INVOICE_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    vendor_name: { type: ['string', 'null'], description: 'Legal or trading name of the supplier/vendor.' },
    vendor_address: { type: ['string', 'null'], description: 'Full postal address of the supplier.' },
    vendor_email: { type: ['string', 'null'], description: 'Supplier email address if shown.' },
    vendor_phone: { type: ['string', 'null'], description: 'Supplier contact telephone number if shown.' },
    invoice_number: { type: ['string', 'null'], description: 'Exact invoice reference/number.' },
    invoice_date: { type: ['string', 'null'], description: 'Invoice issue date formatted YYYY-MM-DD.' },
    due_date: { type: ['string', 'null'], description: 'Payment due date formatted YYYY-MM-DD.' },
    purchase_order_number: { type: ['string', 'null'], description: 'Purchase order / PO reference if present.' },
    currency: { type: ['string', 'null'], description: '3-letter ISO 4217 currency code (e.g., GBP, USD, EUR).' },
    subtotal: { type: ['number', 'null'], description: 'Printed subtotal before tax and discount.' },
    total_tax: { type: ['number', 'null'], description: 'Printed total tax / VAT / GST amount.' },
    discount: { type: ['number', 'null'], description: 'Printed discount amount as a positive number if deducted, else null.' },
    grand_total: { type: ['number', 'null'], description: 'Printed grand total / invoice total.' },
    amount_due: { type: ['number', 'null'], description: 'Printed balance due / amount payable.' },
    line_items: {
      type: 'array',
      description: 'All invoice line items in printed order.',
      items: {
        type: 'object',
        properties: {
          description: { type: ['string', 'null'] },
          quantity: { type: ['number', 'null'] },
          unit_price: { type: ['number', 'null'] },
          tax_rate: { type: ['number', 'null'], description: 'Tax rate percentage (e.g., 20 for 20%) if shown.' },
          tax_amount: { type: ['number', 'null'] },
          line_total: { type: ['number', 'null'], description: 'Printed line total amount for this row.' },
          is_uncertain: { type: 'boolean', description: 'True if any value in this row is hard to read or ambiguous.' },
          uncertainty_note: { type: ['string', 'null'] },
        },
        required: ['description', 'quantity', 'unit_price', 'tax_rate', 'tax_amount', 'line_total', 'is_uncertain'],
      },
    },
    uncertain_fields: {
      type: 'array',
      description: 'List of fields that are unreadable, faded, cropped, or ambiguous.',
      items: {
        type: 'object',
        properties: {
          field: { type: 'string', description: 'Field name, e.g., invoice_number or grand_total.' },
          reason: { type: 'string', description: 'Why the field could not be read reliably.' },
          supporting_text: { type: ['string', 'null'], description: 'Raw text fragment seen near the field.' },
        },
        required: ['field', 'reason'],
      },
    },
    evidence: {
      type: 'array',
      description: 'Verbatim supporting text snippets for key extracted fields.',
      items: {
        type: 'object',
        properties: {
          field: { type: 'string' },
          snippet: { type: 'string' },
        },
        required: ['field', 'snippet'],
      },
    },
    extraction_notes: { type: ['string', 'null'], description: 'Brief objective notes on document legibility or layout.' },
  },
  required: [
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
    'line_items',
    'uncertain_fields',
    'evidence',
  ],
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(err) {
  const status = err?.status || err?.statusCode || err?.code;
  const msg = String(err?.message || '');
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('DEADLINE_EXCEEDED')
  );
}

/**
 * Sends a PDF or image buffer to Gemini using the Interactions API
 * and returns parsed structured invoice JSON.
 */
export async function extractInvoiceWithGemini({
  buffer,
  mimeType,
  originalFilename,
  supplementaryText = '',
}) {
  const ai = getGeminiClient();
  const base64Data = buffer.toString('base64');
  const isPdf = mimeType === 'application/pdf';

  const mediaBlock = isPdf
    ? {
        type: 'document',
        mime_type: 'application/pdf',
        data: base64Data,
      }
    : {
        type: 'image',
        mime_type: mimeType,
        data: base64Data,
      };

  const promptParts = [
    `Extract all structured vendor, invoice metadata, line item, and financial total fields from this supplier invoice (filename: "${originalFilename}").`,
    'Inspect the visual document carefully so scanned pages, tables, headers, footers, stamps, and totals are captured verbatim without modifying numbers.',
  ];

  if (supplementaryText && supplementaryText.trim().length > 20) {
    // Include up to 12k chars of embedded PDF text strictly as supplementary cross-reference
    promptParts.push(
      'Embedded PDF text layer (use only to verify spelling/digits; trust the visual document when they conflict):\n' +
        supplementaryText.trim().slice(0, 12000)
    );
  }

  let lastError = null;
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const interaction = await ai.interactions.create({
        model: DEFAULT_MODEL,
        system_instruction: SYSTEM_INSTRUCTION,
        input: [
          mediaBlock,
          {
            type: 'text',
            text: promptParts.join('\n\n'),
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: INVOICE_EXTRACTION_SCHEMA,
        },
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('Gemini returned an empty response for this invoice document.');
      }

      let parsed;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        // Handle rare fenced JSON fallback if returned
        const cleaned = rawText
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        parsed = JSON.parse(cleaned);
      }

      return {
        parsed,
        modelUsed: DEFAULT_MODEL,
      };
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts && isRetryableError(err)) {
        await sleep(800 * 2 ** (attempt - 1));
        continue;
      }
      break;
    }
  }

  const status = lastError?.status || lastError?.statusCode || 502;
  const message = lastError?.message || 'Gemini invoice extraction failed.';
  const wrapped = new Error(`Gemini extraction error: ${message}`);
  wrapped.statusCode = status >= 400 && status < 600 ? status : 502;
  wrapped.code =
    status === 403 || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
      ? 'GEMINI_AUTH_ERROR'
      : status === 429 || message.includes('RESOURCE_EXHAUSTED')
      ? 'GEMINI_RATE_LIMITED'
      : 'GEMINI_EXTRACTION_FAILED';
  throw wrapped;
}
