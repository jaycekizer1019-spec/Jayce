import { nanoid } from 'nanoid';
import { db } from '../db.js';

export const now = () => new Date().toISOString();
export const id = () => nanoid();

/** Express async handler that funnels rejections into the error middleware. */
export function ah(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

/** Validate with a zod schema, throwing a 400-shaped error on failure. */
export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const err = new Error('Validation failed');
    err.status = 400;
    err.details = result.error.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    }));
    throw err;
  }
  return result.data;
}

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function audit(req, { action, entity, entityId, summary, meta }) {
  db.prepare(
    `INSERT INTO audit_log (id, actor_id, actor_email, action, entity, entity_id, summary, meta_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id(),
    req.user?.id ?? null,
    req.user?.email ?? null,
    action,
    entity,
    entityId ?? null,
    summary ?? null,
    meta ? JSON.stringify(meta) : null,
    now()
  );
}

/** YYYY-MM-DD for a Date or ISO string. */
export function dateOnly(value) {
  if (!value) return null;
  return new Date(value).toISOString().slice(0, 10);
}

export function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Full name honoring a preferred first name. */
export function displayName(emp) {
  return `${emp.preferred_name || emp.first_name} ${emp.last_name}`.trim();
}
