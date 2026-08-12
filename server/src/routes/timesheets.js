import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { ah, audit, httpError, id, now, parse } from '../lib/util.js';
import { bucketHours, hoursBetween } from '../services/payrollEngine.js';
import { getCompany } from '../db.js';

export const timesheetsRouter = Router();
timesheetsRouter.use(requireAuth);

const entryInput = z.object({
  employeeId: z.string().min(1),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.'),
  clockIn: z.string().optional().nullable(),
  clockOut: z.string().optional().nullable(),
  breakMinutes: z.number().int().min(0).max(1440).default(0),
  hours: z.number().min(0).max(24).optional(),
  category: z.enum(['regular', 'pto', 'sick', 'holiday', 'unpaid']).default('regular'),
  note: z.string().optional().nullable(),
  approved: z.boolean().default(false),
});

timesheetsRouter.get('/', ah(async (req, res) => {
  const { employeeId, from, to, approved, limit = '500' } = req.query;
  const where = [];
  const params = { limit: Math.min(Number(limit) || 500, 2000) };

  if (employeeId) { where.push('t.employee_id = @employeeId'); params.employeeId = employeeId; }
  if (from) { where.push('t.work_date >= @from'); params.from = from; }
  if (to) { where.push('t.work_date <= @to'); params.to = to; }
  if (approved === 'true') where.push('t.approved = 1');
  if (approved === 'false') where.push('t.approved = 0');

  const entries = db.prepare(`
    SELECT t.*, e.first_name, e.last_name, e.preferred_name, e.avatar_seed, e.pay_type, e.pay_rate_cents
    FROM time_entries t
    JOIN employees e ON e.id = t.employee_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY t.work_date DESC, t.clock_in DESC
    LIMIT @limit`).all(params);

  res.json({ entries, summary: summarize(entries) });
}));

/** Anyone currently clocked in (clock_out is null). Drives the live board. */
timesheetsRouter.get('/active', ah(async (_req, res) => {
  const entries = db.prepare(`
    SELECT t.*, e.first_name, e.last_name, e.preferred_name, e.avatar_seed, e.job_title, e.department
    FROM time_entries t
    JOIN employees e ON e.id = t.employee_id
    WHERE t.clock_out IS NULL AND t.clock_in IS NOT NULL
    ORDER BY t.clock_in`).all();
  res.json({ entries });
}));

timesheetsRouter.post('/', requireRole('manager'), ah(async (req, res) => {
  const body = parse(entryInput, req.body);
  const record = buildEntry(body);
  insertEntry(record);
  audit(req, { action: 'time.create', entity: 'time_entry', entityId: record.id, summary: `Logged ${record.hours}h on ${record.work_date}` });
  res.status(201).json({ entry: db.prepare('SELECT * FROM time_entries WHERE id = ?').get(record.id) });
}));

/** Clock in — refuses to open a second concurrent entry. */
timesheetsRouter.post('/clock-in', requireRole('manager'), ah(async (req, res) => {
  const { employeeId, note } = parse(z.object({
    employeeId: z.string().min(1),
    note: z.string().optional().nullable(),
  }), req.body);

  const open = db.prepare('SELECT id FROM time_entries WHERE employee_id = ? AND clock_out IS NULL AND clock_in IS NOT NULL').get(employeeId);
  if (open) throw httpError(409, 'This employee is already clocked in.');

  const ts = now();
  const record = {
    id: id(), employee_id: employeeId, work_date: ts.slice(0, 10),
    clock_in: ts, clock_out: null, break_minutes: 0, hours: 0,
    category: 'regular', note: note ?? null, approved: 0,
    locked_run_id: null, created_at: ts, updated_at: ts,
  };
  insertEntry(record);
  audit(req, { action: 'time.clock_in', entity: 'time_entry', entityId: record.id, summary: 'Clocked in' });
  res.status(201).json({ entry: record });
}));

timesheetsRouter.post('/clock-out', requireRole('manager'), ah(async (req, res) => {
  const { employeeId, breakMinutes = 0 } = parse(z.object({
    employeeId: z.string().min(1),
    breakMinutes: z.number().int().min(0).max(1440).default(0),
  }), req.body);

  const open = db.prepare('SELECT * FROM time_entries WHERE employee_id = ? AND clock_out IS NULL AND clock_in IS NOT NULL ORDER BY clock_in DESC LIMIT 1').get(employeeId);
  if (!open) throw httpError(409, 'This employee is not clocked in.');

  const ts = now();
  const hours = hoursBetween(open.clock_in, ts, breakMinutes);
  db.prepare('UPDATE time_entries SET clock_out = ?, break_minutes = ?, hours = ?, updated_at = ? WHERE id = ?')
    .run(ts, breakMinutes, hours, ts, open.id);

  audit(req, { action: 'time.clock_out', entity: 'time_entry', entityId: open.id, summary: `Clocked out after ${hours}h` });
  res.json({ entry: db.prepare('SELECT * FROM time_entries WHERE id = ?').get(open.id) });
}));

timesheetsRouter.put('/:id', requireRole('manager'), ah(async (req, res) => {
  const existing = db.prepare('SELECT * FROM time_entries WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Time entry not found.');
  if (existing.locked_run_id) {
    throw httpError(409, 'This entry is locked to a processed pay run and cannot be edited.');
  }

  const body = parse(entryInput.partial(), req.body);
  const merged = {
    ...existing,
    work_date: body.workDate ?? existing.work_date,
    clock_in: body.clockIn !== undefined ? body.clockIn : existing.clock_in,
    clock_out: body.clockOut !== undefined ? body.clockOut : existing.clock_out,
    break_minutes: body.breakMinutes ?? existing.break_minutes,
    category: body.category ?? existing.category,
    note: body.note !== undefined ? body.note : existing.note,
    approved: body.approved !== undefined ? (body.approved ? 1 : 0) : existing.approved,
  };

  // Explicit hours win; otherwise recompute from the clock pair.
  merged.hours =
    body.hours !== undefined
      ? body.hours
      : merged.clock_in && merged.clock_out
        ? hoursBetween(merged.clock_in, merged.clock_out, merged.break_minutes)
        : existing.hours;

  db.prepare(`
    UPDATE time_entries SET work_date = @work_date, clock_in = @clock_in, clock_out = @clock_out,
      break_minutes = @break_minutes, hours = @hours, category = @category, note = @note,
      approved = @approved, updated_at = @updated_at
    WHERE id = @id`).run({ ...merged, updated_at: now() });

  res.json({ entry: db.prepare('SELECT * FROM time_entries WHERE id = ?').get(req.params.id) });
}));

timesheetsRouter.post('/approve', requireRole('manager'), ah(async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.string()).min(1) }), req.body);
  const stmt = db.prepare('UPDATE time_entries SET approved = 1, updated_at = ? WHERE id = ? AND locked_run_id IS NULL');
  const run = db.transaction((list) => { for (const entryId of list) stmt.run(now(), entryId); });
  run(ids);
  audit(req, { action: 'time.approve', entity: 'time_entry', summary: `Approved ${ids.length} entries` });
  res.json({ approved: ids.length });
}));

timesheetsRouter.delete('/:id', requireRole('manager'), ah(async (req, res) => {
  const existing = db.prepare('SELECT * FROM time_entries WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Time entry not found.');
  if (existing.locked_run_id) throw httpError(409, 'This entry is locked to a processed pay run.');
  db.prepare('DELETE FROM time_entries WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
}));

/**
 * Per-employee hour buckets for a date range — the preview payroll uses to
 * show what a run will cost before you commit to it.
 */
timesheetsRouter.get('/summary', ah(async (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) throw httpError(400, 'from and to dates are required.');
  const company = getCompany();

  const employees = db.prepare("SELECT * FROM employees WHERE status IN ('active','leave')").all();
  const stmt = db.prepare('SELECT * FROM time_entries WHERE employee_id = ? AND work_date BETWEEN ? AND ?');

  const rows = employees.map((e) => {
    const entries = stmt.all(e.id, from, to);
    const buckets = bucketHours(entries, {
      overtimeThreshold: company.overtime_threshold,
      doubletimeThreshold: company.doubletime_threshold,
      exemptFromOt: Boolean(e.exempt_from_ot) || e.pay_type === 'salary',
    });
    return {
      employeeId: e.id,
      name: `${e.preferred_name || e.first_name} ${e.last_name}`,
      department: e.department,
      payType: e.pay_type,
      entryCount: entries.length,
      unapproved: entries.filter((x) => !x.approved).length,
      ...buckets,
    };
  });

  res.json({ from, to, rows });
}));

// ── helpers ────────────────────────────────────────────────────────────────

function buildEntry(body) {
  const ts = now();
  const hours =
    body.hours !== undefined
      ? body.hours
      : hoursBetween(body.clockIn, body.clockOut, body.breakMinutes);

  return {
    id: id(),
    employee_id: body.employeeId,
    work_date: body.workDate,
    clock_in: body.clockIn || null,
    clock_out: body.clockOut || null,
    break_minutes: body.breakMinutes ?? 0,
    hours,
    category: body.category,
    note: body.note || null,
    approved: body.approved ? 1 : 0,
    locked_run_id: null,
    created_at: ts,
    updated_at: ts,
  };
}

function insertEntry(record) {
  db.prepare(`
    INSERT INTO time_entries (id, employee_id, work_date, clock_in, clock_out, break_minutes,
      hours, category, note, approved, locked_run_id, created_at, updated_at)
    VALUES (@id, @employee_id, @work_date, @clock_in, @clock_out, @break_minutes,
      @hours, @category, @note, @approved, @locked_run_id, @created_at, @updated_at)`).run(record);
}

function summarize(entries) {
  let total = 0;
  let unapproved = 0;
  const byCategory = {};
  for (const e of entries) {
    total += e.hours;
    if (!e.approved) unapproved += 1;
    byCategory[e.category] = (byCategory[e.category] ?? 0) + e.hours;
  }
  return { totalHours: Math.round(total * 100) / 100, count: entries.length, unapproved, byCategory };
}
