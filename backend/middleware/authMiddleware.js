import crypto from 'crypto';

export function requireAuth(req, res, next) {
  if (!req.session?.user) {
    return res.status(401).json({
      error: 'Authentication required. Please log in.',
      code: 'UNAUTHORIZED',
    });
  }

  if (!req.session.user.isActive) {
    return res.status(401).json({
      error: 'Your account is inactive. Please contact an administrator.',
      code: 'ACCOUNT_INACTIVE',
    });
  }

  next();
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.session?.user) {
      return res.status(401).json({
        error: 'Authentication required.',
        code: 'UNAUTHORIZED',
      });
    }

    if (!req.session.user.isActive) {
      return res.status(401).json({
        error: 'Your account is inactive.',
        code: 'ACCOUNT_INACTIVE',
      });
    }

    if (!allowedRoles.includes(req.session.user.role)) {
      return res.status(403).json({
        error: 'You do not have permission to perform this action.',
        code: 'FORBIDDEN',
      });
    }

    next();
  };
}


export function requireCsrf(req, res, next) {
  const sessionToken = req.session?.csrfToken;
  const requestToken = req.get('X-CSRF-Token');

  if (
    typeof sessionToken !== 'string' ||
    typeof requestToken !== 'string'
  ) {
    return res.status(403).json({
      error: 'Invalid or missing CSRF token.',
      code: 'CSRF_INVALID',
    });
  }

  const sessionBuffer = Buffer.from(sessionToken);
  const requestBuffer = Buffer.from(requestToken);

  if (
    sessionBuffer.length !== requestBuffer.length ||
    !crypto.timingSafeEqual(sessionBuffer, requestBuffer)
  ) {
    return res.status(403).json({
      error: 'Invalid or missing CSRF token.',
      code: 'CSRF_INVALID',
    });
  }

  next();
}
