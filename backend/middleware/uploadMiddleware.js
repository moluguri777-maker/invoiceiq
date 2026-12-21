import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.resolve(__dirname, '..', 'uploads');
// Ensure private upload directory exists
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const ALLOWED_MIME_EXTENSIONS = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
};

const MAX_MB = Number(process.env.UPLOAD_MAX_MB || 15);
export const MAX_FILE_SIZE_BYTES = (Number.isFinite(MAX_MB) && MAX_MB > 0 ? MAX_MB : 15) * 1024 * 1024;

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const originalExt = path.extname(file.originalname || '').toLowerCase();
    const allowedExts = ALLOWED_MIME_EXTENSIONS[file.mimetype] || [];
    const safeExt = allowedExts.includes(originalExt) ? originalExt : allowedExts[0] || '';
    const uniqueName = `${crypto.randomUUID()}${safeExt}`;
    cb(null, uniqueName);
  },
});

function fileFilter(_req, file, cb) {
  const allowedExts = ALLOWED_MIME_EXTENSIONS[file.mimetype];
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!allowedExts || !allowedExts.includes(ext)) {
    const err = new Error(
      'Unsupported file format. Please upload a PDF, JPG, JPEG, or PNG invoice document.'
    );
    err.statusCode = 400;
    err.code = 'INVALID_FILE_TYPE';
    return cb(err, false);
  }
  return cb(null, true);
}

export const uploadInvoiceFile = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
}).single('invoice');

/**
 * Verifies the actual file magic bytes match the declared MIME type
 * so renamed executables or invalid payloads are rejected immediately.
 */
export async function verifyUploadedFileSignature(filePath, mimeType) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(16);
    const { bytesRead } = await handle.read(buf, 0, 16, 0);
    if (bytesRead < 4) return false;

    if (mimeType === 'application/pdf') {
      return buf.subarray(0, 5).toString('ascii') === '%PDF-';
    }
    if (mimeType === 'image/jpeg') {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      return pngSig.every((byte, idx) => buf[idx] === byte);
    }
    return false;
  } finally {
    await handle.close();
  }
}

/**
 * Safely resolves a stored filename strictly inside UPLOADS_DIR.
 */
export function resolveUploadPath(storedFilename) {
  if (!storedFilename || typeof storedFilename !== 'string') {
    return null;
  }
  const baseName = path.basename(storedFilename);
  if (baseName !== storedFilename) return null;
  const resolved = path.resolve(UPLOADS_DIR, baseName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}
