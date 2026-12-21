# InvoiceIQ – Verification Log

**Test Date:** 20 December 2026

| Test ID | Test Scenario | Expected Result | Actual Result | Status |
|---|---|---|---|---|
| TC-01 | Digital PDF extraction | Extract invoice fields and line items accurately | Fields and 2 line items extracted correctly | PASS |
| TC-02 | Exact duplicate upload | Detect identical invoice/document | Exact duplicate detected | PASS |
| TC-03 | Duplicate approval safeguard | Block approval without acknowledgement and written note | Approval blocked as expected | PASS |
| TC-04 | Incorrect financial total | Detect mismatch in grand total | ₹380 discrepancy detected | PASS |
| TC-05 | Missing invoice number | Leave missing field blank and flag validation | Invoice Number Exists failed | PASS |
| TC-06 | Scanned PDF extraction | Extract data from scanned document | Scanned PDF extracted successfully | PASS |
| TC-07 | Corrupted PDF | Reject malformed document gracefully | Gemini returned extraction error; failure logged | PASS |
| TC-08 | Audit history | Record upload, extraction, validation and failure events | Events recorded with actors and timestamps | PASS |
| TC-09 | Manual review | Allow escalation and save reviewer note | Manual-review event and note recorded | PASS |

**Note:** PASS means the application behaved as expected for the tested scenario. It does not imply exhaustive production testing.
