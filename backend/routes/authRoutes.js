
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  login,
  getCurrentUser,
  logout,
} from '../controllers/authController.js';
import {
  requireAuth,
  requireCsrf,
} from '../middleware/authMiddleware.js';

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    error: 'Too many login attempts. Please try again later.',
    code: 'LOGIN_RATE_LIMITED',
  },
});

router.post('/login', loginLimiter, login);

router.get('/me', requireAuth, getCurrentUser);

router.post('/logout', requireAuth, requireCsrf, logout);

export default router;
