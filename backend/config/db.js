import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let pool = null;
let dbState = {
  configured: false,
  connected: false,
  database: null,
  host: null,
  error: null,
  initialized: false,
};

function getDbConfig() {
  const host = process.env.DB_HOST?.trim();
  const user = process.env.DB_USER?.trim();
  const database = process.env.DB_NAME?.trim();
  const port = Number(process.env.DB_PORT || 3306);
  const password = process.env.DB_PASSWORD ?? '';
  const sslEnabled = String(process.env.DB_SSL || '').toLowerCase() === 'true';

  if (!host || !user || !database) {
    return null;
  }

  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 3306,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: 10,
    maxIdle: 10,
    idleTimeout: 60000,
    queueLimit: 0,
    enableKeepAlive: true,
    dateStrings: ['DATE'],
    multipleStatements: false,
    ...(sslEnabled ? { ssl: { rejectUnauthorized: true } } : {}),
  };
}

export function getRequiredDbEnvVars() {
  return ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];
}

export function getDbStatus() {
  return {
    configured: dbState.configured,
    connected: dbState.connected,
    initialized: dbState.initialized,
    database: dbState.database,
    host: dbState.host,
    error: dbState.error,
    requiredEnvVars: getRequiredDbEnvVars(),
  };
}

async function runSchemaStatements(connection) {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const rawSql = fs.readFileSync(schemaPath, 'utf8');

  // Remove line comments and split individual CREATE TABLE statements safely
  const cleaned = rawSql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  const statements = cleaned
    .split(';')
    .map((stmt) => stmt.trim())
    .filter(Boolean);

  for (const stmt of statements) {
    await connection.query(stmt);
  }
}

export async function initDatabase() {
  const config = getDbConfig();
  if (!config) {
    dbState = {
      configured: false,
      connected: false,
      initialized: false,
      database: null,
      host: null,
      error:
        'MySQL connection environment variables are not configured. Set DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, and DB_NAME.',
    };
    return dbState;
  }

  dbState.configured = true;
  dbState.host = config.host;
  dbState.database = config.database;

  try {
    if (pool) {
      await pool.end().catch(() => {});
      pool = null;
    }

    // Attempt to ensure target database exists if user has permission
    try {
      const bootstrapConn = await mysql.createConnection({
        host: config.host,
        port: config.port,
        user: config.user,
        password: config.password,
        ...(config.ssl ? { ssl: config.ssl } : {}),
      });
      const safeDbName = config.database.replace(/`/g, '``');
      await bootstrapConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${safeDbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
      await bootstrapConn.end();
    } catch {
      // Managed MySQL providers often disallow CREATE DATABASE; proceed to connect directly.
    }

    pool = mysql.createPool(config);
    const conn = await pool.getConnection();
    try {
      await conn.ping();
      await runSchemaStatements(conn);
      dbState.connected = true;
      dbState.initialized = true;
      dbState.error = null;
    } finally {
      conn.release();
    }
  } catch (err) {
    dbState.connected = false;
    dbState.initialized = false;
    dbState.error = err.code
      ? `${err.code}: ${err.message}`
      : err.message || 'Unable to connect to MySQL database.';
    if (pool) {
      await pool.end().catch(() => {});
      pool = null;
    }
  }

  return dbState;
}

export function getPool() {
  if (!pool || !dbState.connected) {
    const err = new Error(
      dbState.error ||
        'MySQL database is not connected. Configure DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, and DB_NAME.'
    );
    err.statusCode = 503;
    err.code = 'DB_UNAVAILABLE';
    throw err;
  }
  return pool;
}

export async function pingDatabase() {
  if (!pool) {
    return initDatabase();
  }
  try {
    const conn = await pool.getConnection();
    try {
      await conn.ping();
      if (!dbState.initialized) {
        await runSchemaStatements(conn);
        dbState.initialized = true;
      }
      dbState.connected = true;
      dbState.error = null;
    } finally {
      conn.release();
    }
  } catch (err) {
    dbState.connected = false;
    dbState.error = err.code ? `${err.code}: ${err.message}` : err.message;
  }
  return getDbStatus();
}
