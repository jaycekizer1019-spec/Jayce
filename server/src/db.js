import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(__dirname, '..', 'data', 'aurum.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(sql);
  ensureCompany();
}

function ensureCompany() {
  const row = db.prepare('SELECT id FROM company WHERE id = 1').get();
  if (row) return;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO company (id, legal_name, dba, pay_frequency, created_at, updated_at)
     VALUES (1, ?, ?, 'biweekly', ?, ?)`
  ).run('Your Company, LLC', 'Your Company', now, now);
}

export function getCompany() {
  return db.prepare('SELECT * FROM company WHERE id = 1').get();
}

/** Wrap a function so every statement inside runs in one transaction. */
export function tx(fn) {
  return db.transaction(fn);
}

export { DB_PATH };
