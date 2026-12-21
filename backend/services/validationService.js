import { toNullableIsoDate, toNullableNumber } from '../utils/invoiceNormalizer.js';

const ROUNDING_TOLERANCE = 0.02;
const ROUNDING_TOLERANCE_CENTS = Math.round(ROUNDING_TOLERANCE * 100);

function round2(num) {
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function toCents(num) {
  return Math.round(round2(num) * 100);
}

function absDiff(a, b) {
  return Math.abs(toCents(a) - toCents(b)) / 100;
}

function withinTolerance(a, b) {
  return Math.abs(toCents(a) - toCents(b)) <= ROUNDING_TOLERANCE_CENTS;
}

function fmtMoney(val, currency) {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'Missing';
  const prefix = currency ? `${currency} ` : '';
  return `${prefix}${round2(val).toFixed(2)}`;
}

/**
 * Deterministic financial validation service.
 * Never relies on AI judgement and never mutates extracted values.
 */
export function validateInvoice(invoice, lineItems = []) {
  const results = [];
  const currency = invoice?.currency || null;

  // 1. Vendor name exists
  const vendorName = typeof invoice?.vendor_name === 'string' ? invoice.vendor_name.trim() : '';
  results.push({
    check_key: 'vendor_name_exists',
    validation_name: 'Vendor Name Exists',
    status: vendorName ? 'PASSED' : 'FAILED',
    expected_value: 'Non-empty vendor name',
    actual_value: vendorName || 'Missing',
    explanation: vendorName
      ? 'Vendor name was captured and can be normalized for duplicate checks.'
      : 'Vendor name is missing. Enter the supplier name manually before approving.',
  });

  // 2. Invoice number exists
  const invoiceNumber =
    typeof invoice?.invoice_number === 'string' ? invoice.invoice_number.trim() : '';
  results.push({
    check_key: 'invoice_number_exists',
    validation_name: 'Invoice Number Exists',
    status: invoiceNumber ? 'PASSED' : 'FAILED',
    expected_value: 'Non-empty invoice number',
    actual_value: invoiceNumber || 'Missing',
    explanation: invoiceNumber
      ? 'Invoice number is present for tracking and duplicate matching.'
      : 'Invoice number is missing. Enter the exact supplier reference before approving.',
  });

  // 3. Invoice date is valid
  const rawInvDate = invoice?.invoice_date || null;
  const invDate = toNullableIsoDate(rawInvDate);
  results.push({
    check_key: 'invoice_date_valid',
    validation_name: 'Invoice Date Valid',
    status: invDate ? 'PASSED' : 'FAILED',
    expected_value: 'Valid YYYY-MM-DD date',
    actual_value: rawInvDate ? String(rawInvDate) : 'Missing',
    explanation: invDate
      ? `Invoice date (${invDate}) is a valid calendar date.`
      : rawInvDate
      ? `Value "${rawInvDate}" is not a valid calendar date.`
      : 'Invoice date is missing. Verify and enter the issue date.',
  });

  // 4. Due date is valid
  const rawDueDate = invoice?.due_date || null;
  const dueDate = toNullableIsoDate(rawDueDate);
  results.push({
    check_key: 'due_date_valid',
    validation_name: 'Due Date Valid',
    status: dueDate ? 'PASSED' : rawDueDate ? 'FAILED' : 'NOT_VERIFIABLE',
    expected_value: 'Valid YYYY-MM-DD date',
    actual_value: rawDueDate ? String(rawDueDate) : 'Not specified',
    explanation: dueDate
      ? `Payment due date (${dueDate}) is a valid calendar date.`
      : rawDueDate
      ? `Value "${rawDueDate}" is not a valid calendar date.`
      : 'No due date was printed on the invoice.',
  });

  // 5. Due date is not earlier than invoice date
  if (invDate && dueDate) {
    const invMs = Date.parse(`${invDate}T00:00:00Z`);
    const dueMs = Date.parse(`${dueDate}T00:00:00Z`);
    const isOk = dueMs >= invMs;
    results.push({
      check_key: 'due_date_after_invoice_date',
      validation_name: 'Due Date Order Check',
      status: isOk ? 'PASSED' : 'FAILED',
      expected_value: `>= ${invDate}`,
      actual_value: dueDate,
      explanation: isOk
        ? 'Payment due date is on or after the invoice issue date.'
        : `Payment due date (${dueDate}) is earlier than the invoice date (${invDate}).`,
    });
  } else {
    results.push({
      check_key: 'due_date_after_invoice_date',
      validation_name: 'Due Date Order Check',
      status: 'NOT_VERIFIABLE',
      expected_value: 'Both invoice date and due date',
      actual_value: `${invDate || 'Missing'} / ${dueDate || 'Missing'}`,
      explanation: 'Both valid invoice date and due date are required to check date order.',
    });
  }

  // 6. Currency is identified
  const validCurrency =
    typeof currency === 'string' && /^[A-Z]{3}$/.test(currency.trim().toUpperCase());
  results.push({
    check_key: 'currency_identified',
    validation_name: 'Currency Identified',
    status: validCurrency ? 'PASSED' : 'WARNING',
    expected_value: '3-letter ISO 4217 code',
    actual_value: currency || 'Missing',
    explanation: validCurrency
      ? `Currency identified as ${currency.toUpperCase()}.`
      : 'Currency code could not be unambiguously identified. Confirm the currency before approval.',
  });

  // 7. Quantity * Unit Price matches Line Total
  const items = Array.isArray(lineItems) ? lineItems : [];
  if (items.length === 0) {
    results.push({
      check_key: 'line_item_calculations',
      validation_name: 'Line Item Arithmetic (Qty × Unit Price)',
      status: 'NOT_VERIFIABLE',
      expected_value: 'At least one line item',
      actual_value: '0 line items',
      explanation: 'No line items were extracted or entered to verify unit calculations.',
    });
  } else {
    const mismatches = [];
    const taxInclusiveNotes = [];
    let verifiableCount = 0;

    items.forEach((item, index) => {
      const qty = toNullableNumber(item.quantity);
      const unitPrice = toNullableNumber(item.unit_price);
      const lineTotal = toNullableNumber(item.line_total);
      const taxAmount = toNullableNumber(item.tax_amount);
      const taxRate = toNullableNumber(item.tax_rate);

      if (qty !== null && unitPrice !== null && lineTotal !== null) {
        verifiableCount += 1;
        const expected = round2(qty * unitPrice);
        const diff = absDiff(expected, lineTotal);

        if (!withinTolerance(expected, lineTotal)) {
          // Check if line total appears to include tax
          const expectedWithTaxAmt =
            taxAmount !== null ? round2(expected + taxAmount) : null;
          const expectedWithTaxRate =
            taxRate !== null ? round2(expected * (1 + taxRate / 100)) : null;

          if (
            (expectedWithTaxAmt !== null && withinTolerance(expectedWithTaxAmt, lineTotal)) ||
            (expectedWithTaxRate !== null && withinTolerance(expectedWithTaxRate, lineTotal))
          ) {
            taxInclusiveNotes.push(
              `Row ${index + 1}: ${qty} × ${unitPrice} = ${expected.toFixed(2)} (matches ${lineTotal.toFixed(2)} including tax)`
            );
          } else {
            mismatches.push(
              `Row ${index + 1}: expected ${expected.toFixed(2)}, printed ${lineTotal.toFixed(2)} (diff ${diff.toFixed(2)})`
            );
          }
        }
      }
    });

    if (verifiableCount === 0) {
      results.push({
        check_key: 'line_item_calculations',
        validation_name: 'Line Item Arithmetic (Qty × Unit Price)',
        status: 'NOT_VERIFIABLE',
        expected_value: 'Qty, unit price, and line total',
        actual_value: `${items.length} row(s), none fully populated`,
        explanation:
          'Line items are missing quantity, unit price, or line total so row math could not be verified.',
      });
    } else if (mismatches.length > 0) {
      results.push({
        check_key: 'line_item_calculations',
        validation_name: 'Line Item Arithmetic (Qty × Unit Price)',
        status: 'FAILED',
        expected_value: `Within ±${ROUNDING_TOLERANCE.toFixed(2)} per row`,
        actual_value: `${mismatches.length} mismatch(es) of ${verifiableCount} checked`,
        explanation: mismatches.join('; '),
      });
    } else if (taxInclusiveNotes.length > 0) {
      results.push({
        check_key: 'line_item_calculations',
        validation_name: 'Line Item Arithmetic (Qty × Unit Price)',
        status: 'WARNING',
        expected_value: 'Ex-tax line totals',
        actual_value: `${taxInclusiveNotes.length} tax-inclusive row(s)`,
        explanation: `${taxInclusiveNotes.join('; ')}. Verify whether supplier prints tax-inclusive line totals.`,
      });
    } else {
      results.push({
        check_key: 'line_item_calculations',
        validation_name: 'Line Item Arithmetic (Qty × Unit Price)',
        status: 'PASSED',
        expected_value: `Within ±${ROUNDING_TOLERANCE.toFixed(2)} per row`,
        actual_value: `${verifiableCount}/${verifiableCount} rows matched`,
        explanation: 'All verifiable line item quantities multiplied by unit prices match their printed line totals.',
      });
    }
  }

  // 8. Sum of line items matches subtotal
  const subtotal = toNullableNumber(invoice?.subtotal);
  const lineTotals = items
    .map((item) => toNullableNumber(item.line_total))
    .filter((val) => val !== null);

  if (subtotal !== null && lineTotals.length > 0) {
    const sumLines = round2(lineTotals.reduce((acc, v) => acc + v, 0));
    const diff = absDiff(sumLines, subtotal);
    const isOk = withinTolerance(sumLines, subtotal);
    const isIncomplete = lineTotals.length < items.length;

    results.push({
      check_key: 'line_items_sum_matches_subtotal',
      validation_name: 'Line Items Sum vs. Subtotal',
      status: !isOk ? 'FAILED' : isIncomplete ? 'WARNING' : 'PASSED',
      expected_value: fmtMoney(sumLines, currency),
      actual_value: fmtMoney(subtotal, currency),
      explanation: isOk
        ? isIncomplete
          ? `Sum of ${lineTotals.length} of ${items.length} line items equals subtotal, though some rows are missing line totals.`
          : `Sum of ${lineTotals.length} line item(s) matches the printed subtotal within ±${ROUNDING_TOLERANCE.toFixed(2)}.`
        : `Sum of line items (${fmtMoney(sumLines, currency)}) differs from printed subtotal (${fmtMoney(subtotal, currency)}) by ${fmtMoney(diff, currency)}.`,
    });
  } else {
    results.push({
      check_key: 'line_items_sum_matches_subtotal',
      validation_name: 'Line Items Sum vs. Subtotal',
      status: 'NOT_VERIFIABLE',
      expected_value: subtotal !== null ? fmtMoney(subtotal, currency) : 'Subtotal required',
      actual_value: lineTotals.length > 0 ? `${lineTotals.length} line total(s)` : 'No line totals',
      explanation: 'Subtotal and at least one line item total are required to verify the line items sum.',
    });
  }

  // 9. Subtotal + total_tax - discount matches grand_total
  const totalTax = toNullableNumber(invoice?.total_tax);
  const discount = toNullableNumber(invoice?.discount);
  const grandTotal = toNullableNumber(invoice?.grand_total);

  if (subtotal !== null && grandTotal !== null) {
    const effTax = totalTax ?? 0;
    const effDiscount = discount !== null ? Math.abs(discount) : 0;
    const expectedGrand = round2(subtotal + effTax - effDiscount);
    const diff = absDiff(expectedGrand, grandTotal);
    const isOk = withinTolerance(expectedGrand, grandTotal);

    results.push({
      check_key: 'totals_reconciliation',
      validation_name: 'Financial Totals Reconciliation (Subtotal + Tax − Discount)',
      status: isOk ? 'PASSED' : 'FAILED',
      expected_value: fmtMoney(expectedGrand, currency),
      actual_value: fmtMoney(grandTotal, currency),
      explanation: isOk
        ? `Subtotal (${round2(subtotal).toFixed(2)}) + tax (${round2(effTax).toFixed(2)}) − discount (${round2(effDiscount).toFixed(2)}) matches grand total within ±${ROUNDING_TOLERANCE.toFixed(2)}.`
        : `Calculated total (${fmtMoney(expectedGrand, currency)}) differs from printed grand total (${fmtMoney(grandTotal, currency)}) by ${fmtMoney(diff, currency)}.`,
    });
  } else {
    results.push({
      check_key: 'totals_reconciliation',
      validation_name: 'Financial Totals Reconciliation (Subtotal + Tax − Discount)',
      status: 'NOT_VERIFIABLE',
      expected_value: grandTotal !== null ? fmtMoney(grandTotal, currency) : 'Grand total required',
      actual_value: subtotal !== null ? `Subtotal ${fmtMoney(subtotal, currency)}` : 'Subtotal missing',
      explanation: 'Both subtotal and grand total are needed to reconcile overall invoice totals.',
    });
  }

  // 10. Amount due consistency
  const amountDue = toNullableNumber(invoice?.amount_due);
  if (amountDue !== null && grandTotal !== null) {
    const diffCents = toCents(amountDue) - toCents(grandTotal);
    const diff = diffCents / 100;
    if (Math.abs(diffCents) <= ROUNDING_TOLERANCE_CENTS) {
      results.push({
        check_key: 'amount_due_consistency',
        validation_name: 'Amount Due Consistency',
        status: 'PASSED',
        expected_value: fmtMoney(grandTotal, currency),
        actual_value: fmtMoney(amountDue, currency),
        explanation: 'Printed amount due matches the invoice grand total.',
      });
    } else if (diffCents < -ROUNDING_TOLERANCE_CENTS) {
      results.push({
        check_key: 'amount_due_consistency',
        validation_name: 'Amount Due Consistency',
        status: 'WARNING',
        expected_value: fmtMoney(grandTotal, currency),
        actual_value: fmtMoney(amountDue, currency),
        explanation: `Amount due is ${fmtMoney(Math.abs(diff), currency)} lower than grand total. Confirm if a deposit, partial payment, or credit note applies.`,
      });
    } else {
      results.push({
        check_key: 'amount_due_consistency',
        validation_name: 'Amount Due Consistency',
        status: 'FAILED',
        expected_value: `<= ${fmtMoney(grandTotal, currency)}`,
        actual_value: fmtMoney(amountDue, currency),
        explanation: `Amount due exceeds the invoice grand total by ${fmtMoney(diff, currency)}. Verify prior balance charges or OCR digits.`,
      });
    }
  } else {
    results.push({
      check_key: 'amount_due_consistency',
      validation_name: 'Amount Due Consistency',
      status: 'NOT_VERIFIABLE',
      expected_value: grandTotal !== null ? fmtMoney(grandTotal, currency) : 'Grand total required',
      actual_value: amountDue !== null ? fmtMoney(amountDue, currency) : 'Not printed',
      explanation:
        amountDue === null
          ? 'Amount due was not separately printed on the invoice.'
          : 'Grand total is missing, so amount due could not be compared.',
    });
  }

  const hasFailed = results.some((r) => r.status === 'FAILED');
  const hasWarning = results.some((r) => r.status === 'WARNING');
  const validation_status = hasFailed ? 'failed' : hasWarning ? 'warning' : 'passed';

  return {
    validation_status,
    tolerance: ROUNDING_TOLERANCE,
    results,
  };
}
