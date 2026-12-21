const LEGAL_SUFFIXES = new Set([
  'ltd',
  'limited',
  'inc',
  'incorporated',
  'llc',
  'llp',
  'lp',
  'plc',
  'pty',
  'corp',
  'corporation',
  'co',
  'company',
  'gmbh',
  'bv',
  'ag',
  'sa',
  'sarl',
  'the',
]);

/**
 * Normalizes a vendor name for duplicate comparison:
 * lowercases, strips punctuation, removes common legal entity suffixes,
 * and collapses whitespace.
 */
export function normalizeVendorName(name) {
  if (!name || typeof name !== 'string') return '';
  const cleaned = name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const tokens = cleaned.split(' ').filter((token) => token && !LEGAL_SUFFIXES.has(token));
  return (tokens.length > 0 ? tokens : cleaned.split(' ')).join(' ');
}

/**
 * Normalizes an invoice number for exact matching:
 * uppercases and removes whitespace, dashes, slashes, underscores, and dots.
 */
export function normalizeInvoiceNumber(invoiceNumber) {
  if (!invoiceNumber || typeof invoiceNumber !== 'string') return '';
  return invoiceNumber
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .trim();
}

/**
 * Strips leading zeroes from numeric segments of an invoice number
 * (e.g., "INV-2026-0042" -> "INV202642", "INV-00042" -> "INV42")
 * to catch zero-padding discrepancies while preserving alphanumeric prefixes.
 */
export function canonicalInvoiceNumber(invoiceNumber) {
  if (!invoiceNumber || typeof invoiceNumber !== 'string') return '';
  const segments = invoiceNumber
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  if (segments.length === 0) return '';
  return segments
    .map((seg) => (/^\d+$/.test(seg) ? seg.replace(/^0+(\d+)$/, '$1') : seg.replace(/^([A-Z]+)0+(\d+)$/, '$1$2')))
    .join('');
}

/**
 * Computes Levenshtein edit distance between two strings.
 */
export function levenshteinDistance(a, b) {
  if (!a && !b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;
  if (a === b) return 0;

  const matrix = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i += 1) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) matrix[0][j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[a.length][b.length];
}

/**
 * Parses a numeric value safely without inventing defaults.
 * Supports currency symbols, thousand commas, and parenthesized negatives like "(50.00)".
 * Returns null if input is null, undefined, empty, or non-finite.
 */
export function toNullableNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const isParenNegative = /^\([^()]*\)$/.test(trimmed);
    const cleaned = trimmed.replace(/[(),\s%]/g, '').replace(/[^0-9.\-]/g, '');
    if (!cleaned || !/^-?\d*(\.\d+)?$/.test(cleaned) || cleaned === '-' || cleaned === '.') {
      return null;
    }
    const num = Number(cleaned);
    if (!Number.isFinite(num)) return null;
    return isParenNegative ? -Math.abs(num) : num;
  }
  return null;
}

/**
 * Validates and normalizes an ISO date string (YYYY-MM-DD).
 * Returns null if missing or invalid calendar date.
 */
export function toNullableIsoDate(val) {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dateObj = new Date(Date.UTC(year, month - 1, day));
  if (
    dateObj.getUTCFullYear() !== year ||
    dateObj.getUTCMonth() !== month - 1 ||
    dateObj.getUTCDate() !== day
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Normalizes currency to an uppercase 3-letter code where possible.
 */
export function normalizeCurrency(val) {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(trimmed)) return trimmed;
  const symbolMap = {
    '£': 'GBP',
    '$': 'USD',
    '€': 'EUR',
    '₹': 'INR',
    'A$': 'AUD',
    'CA$': 'CAD',
    'C$': 'CAD',
    'NZ$': 'NZD',
    '¥': 'JPY',
  };
  return symbolMap[trimmed] || null;
}

/**
 * Calculates absolute difference in calendar days between two YYYY-MM-DD strings.
 */
export function dateDiffDays(dateA, dateB) {
  const isoA = toNullableIsoDate(dateA);
  const isoB = toNullableIsoDate(dateB);
  if (!isoA || !isoB) return null;
  const msA = Date.parse(`${isoA}T00:00:00Z`);
  const msB = Date.parse(`${isoB}T00:00:00Z`);
  return Math.round(Math.abs(msA - msB) / 86400000);
}
