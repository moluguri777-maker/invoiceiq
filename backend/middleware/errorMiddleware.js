import multer from 'multer';

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: 'Route not found',
    code: 'NOT_FOUND',
    message: `No API endpoint matches ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(err, _req, res, next) {
  if (res.headersSent) {
    return next(err);
  }
  if (err instanceof multer.MulterError) {
    const isTooLarge = err.code === 'LIMIT_FILE_SIZE';
    return res.status(isTooLarge ? 413 : 400).json({
      error: isTooLarge ? 'File exceeds maximum allowed size' : 'File upload error',
      code: err.code,
      message: isTooLarge
        ? `Maximum upload size is ${process.env.UPLOAD_MAX_MB || 15} MB.`
        : err.message,
    });
  }

  const statusCode =
    Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;

  if (statusCode >= 500) {
    console.error('[InvoiceIQ API Error]', err?.code || '', err?.message || err);
  }

  return res.status(statusCode).json({
    error: statusCode >= 500 && !err?.code ? 'Internal server error' : err.message || 'Request failed',
    code: err?.code || 'INTERNAL_ERROR',
    message: err?.message || 'An unexpected error occurred.',
    ...(err?.details ? { details: err.details } : {}),
  });
}
