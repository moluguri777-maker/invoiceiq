
import bcrypt from 'bcryptjs';
import { getPool } from '../config/db.js';
import { randomBytes } from 'crypto';

const COOKIE_NAME = 'invoiceiq.sid';

// Generate a valid dummy hash for timing-consistent invalid-login handling.
const DUMMY_PASSWORD_HASH = await bcrypt.hash(
  randomBytes(32).toString('hex'),
  12
);

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function destroySession(req) {
  return new Promise((resolve, reject) => {
    req.session.destroy((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    isActive: Boolean(user.is_active),
  };
}

export async function login(req, res, next) {
  try {
    const identifier = String(req.body?.identifier || '').trim();
    const password = req.body?.password;

    if (
      !identifier ||
      typeof password !== 'string' ||
      !password ||
      identifier.length > 190 ||
      password.length > 128
    ) {
      return res.status(400).json({
        error: 'Enter a valid username/email and password.',
        code: 'INVALID_INPUT',
      });
    }

    const pool = getPool();

    const [rows] = await pool.execute(
      `SELECT id, username, email, password_hash, role, is_active
       FROM users
       WHERE username = ? OR email = ?
       LIMIT 1`,
      [identifier, identifier]
    );

    const user = rows[0];

    const passwordMatches = await bcrypt.compare(
      password,
      user?.password_hash || DUMMY_PASSWORD_HASH
    );

    if (!user || !passwordMatches || !user.is_active) {
      return res.status(401).json({
        error: 'Invalid username/email or password.',
        code: 'INVALID_CREDENTIALS',
      });
    }

    // Prevent session fixation by regenerating the session after login.
    await regenerateSession(req);

    req.session.user = publicUser(user);
    req.session.csrfToken = randomBytes(32).toString('hex');

    await saveSession(req);

    return res.json({
      message: 'Login successful.',
      user: req.session.user,
      csrfToken: req.session.csrfToken,
    });
  } catch (err) {
    next(err);
  }
}

export async function getCurrentUser(req, res) {
  return res.json({
    authenticated: true,
    user: req.session.user,
    csrfToken: req.session.csrfToken,
  });
}

export async function logout(req, res, next) {
  try {
    await destroySession(req);

    res.clearCookie(COOKIE_NAME, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    });

    return res.json({
      message: 'Logged out successfully.',
    });
  } catch (err) {
    next(err);
  }
}
