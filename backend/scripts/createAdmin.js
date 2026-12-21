
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { createInterface } from 'readline/promises';
import { stdin, stdout } from 'process';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(ROOT_DIR, '.env') });
dotenv.config({ path: path.join(ROOT_DIR, 'backend', '.env') });

async function askHidden(question) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    throw new Error('Run this script in an interactive terminal.');
  }

  stdout.write(question);
  stdin.setRawMode(true);
  stdin.resume();

  return new Promise((resolve, reject) => {
    let value = '';

    function cleanup() {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdout.write('\n');
    }

    function onData(chunk) {
      for (const char of chunk.toString()) {
        if (char === '\u0003') {
          cleanup();
          reject(new Error('Admin creation cancelled.'));
          return;
        }

        if (char === '\r' || char === '\n') {
          cleanup();
          resolve(value);
          return;
        }

        if (char === '\u0008' || char === '\u007f') {
          value = value.slice(0, -1);
        } else if (char >= ' ') {
          value += char;
        }
      }
    }

    stdin.on('data', onData);
  });
}

async function main() {
  const prompt = createInterface({ input: stdin, output: stdout });

  let username;
  let email;

  try {
    username = (await prompt.question('Admin username: ')).trim();
    email = (await prompt.question('Admin email: ')).trim().toLowerCase();
  } finally {
    prompt.close();
  }

  const password = await askHidden('Admin password (minimum 12 characters): ');
  const confirmation = await askHidden('Confirm password: ');

  if (!username || username.length > 80) {
    throw new Error('Username must contain 1–80 characters.');
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190) {
    throw new Error('Enter a valid email address.');
  }

  if (password.length < 12) {
    throw new Error('Password must be at least 12 characters.');
  }

  if (password !== confirmation) {
    throw new Error('Passwords do not match.');
  }

  const { initDatabase, getPool } = await import('../config/db.js');
  const status = await initDatabase();

  if (!status.connected) {
    throw new Error(`Database connection failed: ${status.error}`);
  }

  const pool = getPool();

  try {
    const [existingAdmins] = await pool.execute(
      "SELECT id FROM users WHERE role = 'admin' LIMIT 1"
    );

    if (existingAdmins.length > 0) {
      throw new Error('An Admin account already exists.');
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await pool.execute(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES (?, ?, ?, 'admin', TRUE)`,
      [username, email, passwordHash]
    );

    console.log('\nInvoiceIQ Admin account created successfully.');
    console.log(`Username: ${username}`);
    console.log(`Email: ${email}`);
    console.log('Role: admin');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('\nAdmin creation failed:', error.message);
  process.exitCode = 1;
});
