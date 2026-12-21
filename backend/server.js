
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import session from 'express-session';
import MySQLStoreFactory from 'express-mysql-session';

import { initDatabase } from './config/db.js';
import { errorHandler, notFoundHandler } from './middleware/errorMiddleware.js';
import invoiceRoutes from './routes/invoiceRoutes.js';
import authRoutes from './routes/authRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// Load .env from project root or backend/
dotenv.config({ path: path.join(ROOT_DIR, '.env') });
dotenv.config({ path: path.join(__dirname, '.env') });

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction =
  process.env.NODE_ENV === 'production' || process.argv.includes('--prod');

const SESSION_COOKIE_NAME = 'invoiceiq.sid';
const SESSION_MAX_AGE = 8 * 60 * 60 * 1000;

// Trust reverse proxy headers in hosted environments
app.set('trust proxy', 1);

// Basic defensive HTTP headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Strict CORS configuration
const allowedOrigins = new Set(
  [
    process.env.APP_URL,
    process.env.FRONTEND_URL,
    'http://localhost:3000',
    'http://localhost:5173',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:5173',
  ]
    .filter(Boolean)
    .map((origin) => origin.replace(/\/$/, ''))
);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);

      const normalized = origin.replace(/\/$/, '');

      if (allowedOrigins.has(normalized)) {
        return callback(null, true);
      }

      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
    ],
  })
);

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '2mb' }));

// Never expose backend source files or private uploads via Vite dev server
app.use('/backend', (_req, res) => {
  res.status(404).json({
    error: 'Not found',
    code: 'NOT_FOUND',
  });
});

async function startServer() {
  const dbStatus = await initDatabase();

  if (dbStatus.connected) {
    console.log(
      `[InvoiceIQ] Connected to MySQL database "${dbStatus.database}" on ${dbStatus.host}`
    );

    // Session configuration requires a database connection.
    const sessionSecret = process.env.SESSION_SECRET;

    if (!sessionSecret || sessionSecret.length < 32) {
      throw new Error(
        'SESSION_SECRET is missing or too short. Configure a strong secret in the root .env file.'
      );
    }

    const MySQLStore = MySQLStoreFactory(session);

    const sessionStore = new MySQLStore({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME,

      clearExpired: true,
      checkExpirationInterval: 15 * 60 * 1000,
      expiration: SESSION_MAX_AGE,

      createDatabaseTable: false,

      schema: {
        tableName: 'sessions',
        columnNames: {
          session_id: 'session_id',
          expires: 'expires',
          data: 'data',
        },
      },

      ...(String(process.env.DB_SSL || '').toLowerCase() === 'true'
        ? { ssl: { rejectUnauthorized: true } }
        : {}),
    });

    app.use(
      session({
        name: SESSION_COOKIE_NAME,
        secret: sessionSecret,
        store: sessionStore,
        resave: false,
        saveUninitialized: false,
        rolling: true,
        proxy: isProduction,
        cookie: {
          httpOnly: true,
          secure: isProduction,
          sameSite: 'lax',
          maxAge: SESSION_MAX_AGE,
          path: '/',
        },
      })
    );

    console.log('[InvoiceIQ] MySQL session storage initialized.');

    // Public authentication endpoints, followed by invoice API routes.
    app.use('/api/auth', authRoutes);
    app.use('/api', invoiceRoutes);
  } else {
    console.warn(`[InvoiceIQ] MySQL unavailable: ${dbStatus.error}`);

    // Authentication cannot work without MySQL.
    app.use('/api/auth', (_req, res) => {
      res.status(503).json({
        error: 'Authentication service is temporarily unavailable.',
        code: 'DB_UNAVAILABLE',
      });
    });

    app.use('/api', invoiceRoutes);
  }

  // API fallback and error handling
  app.use('/api', notFoundHandler);
  app.use('/api', errorHandler);

  const distDir = path.join(ROOT_DIR, 'dist');
  let viteLoaded = false;

  if (!isProduction) {
    try {
      const { createServer: createViteServer } = await import('vite');

      const vite = await createViteServer({
        root: ROOT_DIR,
        server: { middlewareMode: true },
        appType: 'spa',
      });

      app.use(vite.middlewares);
      viteLoaded = true;
    } catch (err) {
      console.warn(
        '[InvoiceIQ] Vite is not installed; falling back to static dist/ or API-only mode.',
        err.message
      );
    }
  }

  if (!viteLoaded) {
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));

      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    } else if (isProduction) {
      app.get('*', (_req, res) => {
        res.status(503).send(
          'Production build not found. Run npm run build first.'
        );
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({
          ok: true,
          service: 'InvoiceIQ API',
          message:
            'API is running in standalone backend mode. Run npm run build at project root to serve the frontend.',
        });
      });
    }
  }

  // Final error handler for non-API routes
  app.use(errorHandler);

  app.listen(PORT, '0.0.0.0', () => {
    const displayUrl = isProduction
  ? `http://localhost:${PORT}`
  : `http://localhost:${PORT}`;

console.log(`[InvoiceIQ] Server running at ${displayUrl}`);
  });
}

startServer().catch((err) => {
  console.error('[InvoiceIQ] Fatal startup error:', err);
  process.exit(1);
});
