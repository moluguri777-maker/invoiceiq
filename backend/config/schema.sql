-- InvoiceIQ Relational MySQL Schema
-- Engine: InnoDB | Charset: utf8mb4

CREATE TABLE IF NOT EXISTS invoices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  original_filename VARCHAR(255) NOT NULL,
  stored_filename VARCHAR(255) NOT NULL,
  file_mime_type VARCHAR(100) NOT NULL,
  file_size_bytes INT UNSIGNED NOT NULL,
  file_sha256 CHAR(64) NOT NULL,
  document_type ENUM('digital_pdf', 'scanned_pdf', 'scanned_image') NULL,

  -- Vendor Details
  vendor_name VARCHAR(255) NULL,
  normalized_vendor_name VARCHAR(255) NULL,
  vendor_address TEXT NULL,
  vendor_email VARCHAR(255) NULL,
  vendor_phone VARCHAR(100) NULL,

  -- Invoice Metadata
  invoice_number VARCHAR(120) NULL,
  normalized_invoice_number VARCHAR(120) NULL,
  invoice_date DATE NULL,
  due_date DATE NULL,
  purchase_order_number VARCHAR(120) NULL,
  currency CHAR(3) NULL,

  -- Financial Summary
  subtotal DECIMAL(15, 2) NULL,
  total_tax DECIMAL(15, 2) NULL,
  discount DECIMAL(15, 2) NULL,
  grand_total DECIMAL(15, 2) NULL,
  amount_due DECIMAL(15, 2) NULL,

  -- Workflow & Risk Statuses
  status ENUM(
    'uploaded',
    'extracting',
    'pending_verification',
    'flagged',
    'manual_review',
    'approved',
    'rejected',
    'extraction_failed'
  ) NOT NULL DEFAULT 'uploaded',
  validation_status ENUM('pending', 'passed', 'warning', 'failed') NOT NULL DEFAULT 'pending',
  duplicate_status ENUM('pending', 'clear', 'potential_duplicate', 'exact_duplicate') NOT NULL DEFAULT 'pending',

  -- Structured Extraction & Verification Metadata
  duplicate_matches_json JSON NULL,
  uncertain_fields_json JSON NULL,
  evidence_json JSON NULL,
  extraction_notes TEXT NULL,
  raw_extraction_json JSON NULL,
  extraction_error TEXT NULL,

  -- Human-in-the-loop Verification Acknowledgements
  warnings_acknowledged TINYINT(1) NOT NULL DEFAULT 0,
  duplicate_reviewed TINYINT(1) NOT NULL DEFAULT 0,
  review_notes TEXT NULL,
  reviewed_by VARCHAR(150) NULL,
  reviewed_at DATETIME NULL,

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_stored_filename (stored_filename),
  KEY idx_norm_vendor (normalized_vendor_name),
  KEY idx_norm_invoice_num (normalized_invoice_number),
  KEY idx_dup_vendor_inv (normalized_vendor_name, normalized_invoice_number),
  KEY idx_dup_vendor_amt_date (normalized_vendor_name, grand_total, invoice_date),
  KEY idx_file_sha256 (file_sha256),
  KEY idx_status (status),
  KEY idx_validation_status (validation_status),
  KEY idx_duplicate_status (duplicate_status),
  KEY idx_invoice_date (invoice_date),
  KEY idx_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoice_line_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_id BIGINT UNSIGNED NOT NULL,
  line_order INT UNSIGNED NOT NULL DEFAULT 0,
  description TEXT NULL,
  quantity DECIMAL(14, 4) NULL,
  unit_price DECIMAL(15, 4) NULL,
  tax_rate DECIMAL(7, 4) NULL,
  tax_amount DECIMAL(15, 2) NULL,
  line_total DECIMAL(15, 2) NULL,
  is_uncertain TINYINT(1) NOT NULL DEFAULT 0,
  uncertainty_note VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  KEY idx_line_items_invoice (invoice_id, line_order),
  CONSTRAINT fk_line_items_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoices(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoice_validation_results (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_id BIGINT UNSIGNED NOT NULL,
  check_key VARCHAR(80) NOT NULL,
  validation_name VARCHAR(200) NOT NULL,
  status ENUM('PASSED', 'WARNING', 'FAILED', 'NOT_VERIFIABLE') NOT NULL,
  expected_value VARCHAR(255) NULL,
  actual_value VARCHAR(255) NULL,
  explanation TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  KEY idx_validation_invoice (invoice_id),
  KEY idx_validation_status (status),
  CONSTRAINT fk_validation_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoices(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_id BIGINT UNSIGNED NULL,
  event_type VARCHAR(80) NOT NULL,
  actor VARCHAR(150) NOT NULL DEFAULT 'system',
  summary VARCHAR(500) NOT NULL,
  details_json JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  KEY idx_audit_invoice (invoice_id),
  KEY idx_audit_event_type (event_type),
  KEY idx_audit_created_at (created_at),
  CONSTRAINT fk_audit_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoices(id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- Authentication: application users
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(80) NOT NULL,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'clerk', 'approver') NOT NULL DEFAULT 'clerk',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email),
  INDEX idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Persistent login sessions
CREATE TABLE IF NOT EXISTS sessions (
  session_id VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
  expires INT UNSIGNED NOT NULL,
  data MEDIUMTEXT,
  PRIMARY KEY (session_id),
  INDEX idx_sessions_expires (expires)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
