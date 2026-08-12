import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { ah, audit, httpError, id, now, parse } from '../lib/util.js';

export const scheduleRouter = Router();
scheduleRouter.use(requireAuth);

const SHIFT_COLORS = ['#6366f1', '#06b6d4', '#f59e0b', '#ec4899', '#10b981', '#8b5cf6', '#ef4444'];

const shiftInput = z.object({
  employeeId: z.string().optional().nullable(),
  title: z.string().optional().nullable(),
  startsAt: z.string().min(1),
  endsAt: z.string().min(1),
  breakMinutes: z.number().int().min(0).max(1440).default(0),
  location: z.string().optional().nullable(),
  color: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
  status: z.enum(['draft', 'scheduled', 'published', 'completed', 'cancelled']).default('scheduled'),
  // Recurrence expands into concrete rows at write time — simpler to query,
  // and each instance stays independently editable.
  repeat: z
    .object({
      frequency: z.enum(['daily', 'weekly']),
      interval: z.number().int().min(1).max(12).default(1),
      count: z.number().int().min(1).max(60).default(1),
      weekdays: z.array(z.number().int().min(0).max(6)).optional(),
    })
    .optional()
    .nullable(),
});

// ── read ───────────────────────────────────────────────────────────────────

scheduleRouter.get('/shifts', ah(async (req, res) => {
  const { from, to, employeeId, department } = req.query;
  const where = [];
  const params = {};

  if (from) { where.push('s.ends_at >= @from'); params.from = from; }
  if (to) { where.push('s.starts_at <= @to'); params.to = to; }
  if (employeeId) { where.push('s.employee_id = @employeeId'); params.employeeId = employeeId; }
  if (department && department !== 'all') { where.push('e.department = @department'); params.department = department; }

  const shifts = db.prepare(`
    SELECT s.*, e.first_name, e.last_name, e.preferred_name, e.avatar_seed,
           e.job_title, e.department, e.pay_type, e.pay_rate_cents
    FROM shifts s
    LEFT JOIN employees e ON e.id = s.employee_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY s.starts_at`).all(params);

  res.json({ shifts: shifts.map(decorate) });
}));

/**
 * Everything the calendar needs for a window, in one round trip:
 * shifts, approved time off, and the pay dates that fall inside it.
 */
scheduleRouter.get('/calendar', ah(async (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) throw httpError(400, 'from and to are required.');

  const shifts = db.prepare(`
    SELECT s.*, e.first_name, e.last_name, e.preferred_name, e.avatar_seed, e.department, e.pay_rate_cents, e.pay_type
    FROM shifts s LEFT JOIN employees e ON e.id = s.employee_id
    WHERE s.ends_at >= ? AND s.starts_at <= ? AND s.status <> 'cancelled'
    ORDER BY s.starts_at`).all(from, to);

  const timeOff = db.prepare(`
    SELECT r.*, e.first_name, e.last_name, e.preferred_name, e.avatar_seed
    FROM time_off_requests r JOIN employees e ON e.id = r.employee_id
    WHERE r.end_date >= ? AND r.start_date <= ? AND r.status IN ('approved','pending')
    ORDER BY r.start_date`).all(from.slice(0, 10), to.slice(0, 10));

  const payRuns = db.prepare(`
    SELECT id, label, pay_date, period_start, period_end, status, total_net_cents
    FROM pay_runs WHERE pay_date BETWEEN ? AND ? ORDER BY pay_date`)
    .all(from.slice(0, 10), to.slice(0, 10));

  res.json({ shifts: shifts.map(decorate), timeOff, payRuns });
}));

// ── write ──────────────────────────────────────────────────────────────────

scheduleRouter.post('/shifts', requireRole('manager'), ah(async (req, res) => {
  const body = parse(shiftInput, req.body);
  if (new Date(body.endsAt) <= new Date(body.startsAt)) {
    throw httpError(400, 'Shift end must be after its start.');
  }

  const occurrences = expandRecurrence(body);
  const seriesId = occurrences.length > 1 ? id() : null;
  const ts = now();
  const color = body.color || SHIFT_COLORS[Math.floor(Math.random() * SHIFT_COLORS.length)];

  const stmt = db.prepare(`
    INSERT INTO shifts (id, employee_id, title, starts_at, ends_at, break_minutes, location,
      color, note, status, series_id, created_at, updated_at)
    VALUES (@id, @employee_id, @title, @starts_at, @ends_at, @break_minutes, @location,
      @color, @note, @status, @series_id, @created_at, @updated_at)`);

  const created = [];
  const insertAll = db.transaction((list) => {
    for (const occ of list) {
      const record = {
        id: id(),
        employee_id: body.employeeId || null,
        title: body.title || null,
        starts_at: occ.startsAt,
        ends_at: occ.endsAt,
        break_minutes: body.breakMinutes,
        location: body.location || null,
        color,
        note: body.note || null,
        status: body.status,
        series_id: seriesId,
        created_at: ts,
        updated_at: ts,
      };
      stmt.run(record);
      created.push(record);
    }
  });
  insertAll(occurrences);

  audit(req, {
    action: 'shift.create', entity: 'shift', entityId: created[0]?.id,
    summary: `Created ${created.length} shift${created.length === 1 ? '' : 's'}`,
  });

  res.status(201).json({ shifts: created, seriesId });
}));

scheduleRouter.put('/shifts/:id', requireRole('manager'), ah(async (req, res) => {
  const existing = db.prepare('SELECT * FROM shifts WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Shift not found.');

  const body = parse(shiftInput.partial(), req.body);
  const merged = {
    ...existing,
    employee_id: body.employeeId !== undefined ? body.employeeId || null : existing.employee_id,
    title: body.title !== undefined ? body.title : existing.title,
    starts_at: body.startsAt ?? existing.starts_at,
    ends_at: body.endsAt ?? existing.ends_at,
    break_minutes: body.breakMinutes ?? existing.break_minutes,
    location: body.location !== undefined ? body.location : existing.location,
    color: body.color ?? existing.color,
    note: body.note !== undefined ? body.note : existing.note,
    status: body.status ?? existing.status,
    updated_at: now(),
  };

  if (new Date(merged.ends_at) <= new Date(merged.starts_at)) {
    throw httpError(400, 'Shift end must be after its start.');
  }

  db.prepare(`
    UPDATE shifts SET employee_id = @employee_id, title = @title, starts_at = @starts_at,
      ends_at = @ends_at, break_minutes = @break_minutes, location = @location, color = @color,
      note = @note, status = @status, updated_at = @updated_at
    WHERE id = @id`).run(merged);

  res.json({ shift: decorate(db.prepare(`
    SELECT s.*, e.first_name, e.last_name, e.preferred_name, e.avatar_seed, e.department
    FROM shifts s LEFT JOIN employees e ON e.id = s.employee_id WHERE s.id = ?`).get(req.params.id)) });
}));

scheduleRouter.delete('/shifts/:id', requireRole('manager'), ah(async (req, res) => {
  const { scope } = req.query;
  const existing = db.prepare('SELECT * FROM shifts WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Shift not found.');

  if (scope === 'series' && existing.series_id) {
    const info = db.prepare('DELETE FROM shifts WHERE series_id = ?').run(existing.series_id);
    return res.json({ deleted: info.changes });
  }
  db.prepare('DELETE FROM shifts WHERE id = ?').run(req.params.id);
  res.json({ deleted: 1 });
}));

/** Publish a window of draft shifts — the "send the schedule out" action. */
scheduleRouter.post('/publish', requireRole('manager'), ah(async (req, res) => {
  const { from, to } = parse(z.object({ from: z.string(), to: z.string() }), req.body);
  const info = db.prepare(`
    UPDATE shifts SET status = 'published', updated_at = ?
    WHERE starts_at >= ? AND starts_at <= ? AND status IN ('draft','scheduled')`)
    .run(now(), from, to);
  audit(req, { action: 'shift.publish', entity: 'shift', summary: `Published ${info.changes} shifts` });
  res.json({ published: info.changes });
}));

/**
 * Turn completed shifts into time entries so scheduled work flows into payroll
 * without anyone retyping it. Skips shifts that already produced an entry.
 */
scheduleRouter.post('/convert-to-time', requireRole('manager'), ah(async (req, res) => {
  const { from, to } = parse(z.object({ from: z.string(), to: z.string() }), req.body);

  const shifts = db.prepare(`
    SELECT * FROM shifts
    WHERE employee_id IS NOT NULL AND starts_at >= ? AND starts_at <= ?
      AND status IN ('published','scheduled','completed')`).all(from, to);

  const existsStmt = db.prepare(
    'SELECT id FROM time_entries WHERE employee_id = ? AND work_date = ? AND clock_in = ?'
  );
  const insert = db.prepare(`
    INSERT INTO time_entries (id, employee_id, work_date, clock_in, clock_out, break_minutes,
      hours, category, note, approved, created_at, updated_at)
    VALUES (@id, @employee_id, @work_date, @clock_in, @clock_out, @break_minutes,
      @hours, 'regular', @note, 0, @created_at, @updated_at)`);
  const markDone = db.prepare("UPDATE shifts SET status = 'completed', updated_at = ? WHERE id = ?");

  let created = 0;
  const run = db.transaction(() => {
    for (const s of shifts) {
      if (existsStmt.get(s.employee_id, s.starts_at.slice(0, 10), s.starts_at)) continue;
      const ms = new Date(s.ends_at) - new Date(s.starts_at);
      const hours = Math.max(0, Math.round((ms / 3_600_000 - s.break_minutes / 60) * 100) / 100);
      if (hours <= 0) continue;

      const ts = now();
      insert.run({
        id: id(), employee_id: s.employee_id, work_date: s.starts_at.slice(0, 10),
        clock_in: s.starts_at, clock_out: s.ends_at, break_minutes: s.break_minutes,
        hours, note: s.title ? `Shift: ${s.title}` : 'Scheduled shift',
        created_at: ts, updated_at: ts,
      });
      markDone.run(ts, s.id);
      created += 1;
    }
  });
  run();

  audit(req, { action: 'shift.convert', entity: 'shift', summary: `Converted ${created} shifts to time entries` });
  res.json({ created, scanned: shifts.length });
}));

// ── time off ───────────────────────────────────────────────────────────────

scheduleRouter.get('/time-off', ah(async (req, res) => {
  const { status, employeeId } = req.query;
  const where = [];
  const params = {};
  if (status && status !== 'all') { where.push('r.status = @status'); params.status = status; }
  if (employeeId) { where.push('r.employee_id = @employeeId'); params.employeeId = employeeId; }

  const requests = db.prepare(`
    SELECT r.*, e.first_name, e.last_name, e.preferred_name, e.avatar_seed, e.department, e.job_title
    FROM time_off_requests r JOIN employees e ON e.id = r.employee_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY r.status = 'pending' DESC, r.start_date DESC`).all(params);

  res.json({ requests });
}));

scheduleRouter.post('/time-off', requireRole('manager'), ah(async (req, res) => {
  const body = parse(z.object({
    employeeId: z.string().min(1),
    kind: z.enum(['pto', 'sick', 'unpaid', 'bereavement']).default('pto'),
    startDate: z.string(),
    endDate: z.string(),
    hoursPerDay: z.number().min(0).max(24).default(8),
    reason: z.string().optional().nullable(),
  }), req.body);

  if (body.endDate < body.startDate) throw httpError(400, 'End date must be on or after the start date.');

  const record = {
    id: id(), employee_id: body.employeeId, kind: body.kind,
    start_date: body.startDate, end_date: body.endDate,
    hours_per_day: body.hoursPerDay, reason: body.reason || null,
    status: 'pending', created_at: now(),
  };
  db.prepare(`
    INSERT INTO time_off_requests (id, employee_id, kind, start_date, end_date, hours_per_day, reason, status, created_at)
    VALUES (@id, @employee_id, @kind, @start_date, @end_date, @hours_per_day, @reason, @status, @created_at)`)
    .run(record);

  res.status(201).json({ request: record });
}));

/**
 * Approving PTO also writes the paid-leave time entries, so an approved
 * request actually shows up in the next pay run.
 */
scheduleRouter.post('/time-off/:id/decision', requireRole('manager'), ah(async (req, res) => {
  const { decision } = parse(z.object({ decision: z.enum(['approved', 'denied', 'cancelled']) }), req.body);
  const request = db.prepare('SELECT * FROM time_off_requests WHERE id = ?').get(req.params.id);
  if (!request) throw httpError(404, 'Request not found.');

  const ts = now();
  db.prepare('UPDATE time_off_requests SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?')
    .run(decision, req.user.id, ts, req.params.id);

  let entriesCreated = 0;
  if (decision === 'approved' && request.kind !== 'unpaid') {
    const category = request.kind === 'sick' ? 'sick' : 'pto';
    const insert = db.prepare(`
      INSERT INTO time_entries (id, employee_id, work_date, break_minutes, hours, category, note, approved, created_at, updated_at)
      VALUES (@id, @employee_id, @work_date, 0, @hours, @category, @note, 1, @created_at, @updated_at)`);
    const exists = db.prepare(
      'SELECT id FROM time_entries WHERE employee_id = ? AND work_date = ? AND category = ?'
    );

    const run = db.transaction(() => {
      for (const day of eachDate(request.start_date, request.end_date)) {
        const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
        if (dow === 0 || dow === 6) continue; // weekends aren't PTO days
        if (exists.get(request.employee_id, day, category)) continue;
        insert.run({
          id: id(), employee_id: request.employee_id, work_date: day,
          hours: request.hours_per_day, category,
          note: `Approved ${request.kind}`, created_at: ts, updated_at: ts,
        });
        entriesCreated += 1;
      }
    });
    run();
  }

  audit(req, {
    action: `time_off.${decision}`, entity: 'time_off', entityId: req.params.id,
    summary: `${decision} time off (${entriesCreated} entries created)`,
  });

  res.json({ request: db.prepare('SELECT * FROM time_off_requests WHERE id = ?').get(req.params.id), entriesCreated });
}));

// ── helpers ────────────────────────────────────────────────────────────────

function expandRecurrence(body) {
  const base = { startsAt: body.startsAt, endsAt: body.endsAt };
  if (!body.repeat) return [base];

  const { frequency, interval, count, weekdays } = body.repeat;
  const start = new Date(body.startsAt);
  const durationMs = new Date(body.endsAt) - start;
  const out = [];

  if (frequency === 'weekly' && weekdays?.length) {
    // Walk forward week by week, emitting each selected weekday.
    let weekIndex = 0;
    while (out.length < count && weekIndex < 60) {
      for (const dow of [...weekdays].sort((a, b) => a - b)) {
        if (out.length >= count) break;
        const d = new Date(start);
        const currentDow = d.getDay();
        const delta = (dow - currentDow + 7) % 7;
        d.setDate(d.getDate() + delta + weekIndex * 7 * interval);
        if (d < start) continue;
        out.push({ startsAt: d.toISOString(), endsAt: new Date(d.getTime() + durationMs).toISOString() });
      }
      weekIndex += 1;
    }
    // De-dupe in case the anchor day is also a selected weekday.
    const seen = new Set();
    return out.filter((o) => (seen.has(o.startsAt) ? false : seen.add(o.startsAt)));
  }

  const stepDays = frequency === 'daily' ? interval : 7 * interval;
  for (let i = 0; i < count; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i * stepDays);
    out.push({ startsAt: d.toISOString(), endsAt: new Date(d.getTime() + durationMs).toISOString() });
  }
  return out;
}

function eachDate(from, to) {
  const out = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function decorate(s) {
  if (!s) return s;
  const ms = new Date(s.ends_at) - new Date(s.starts_at);
  const hours = Math.max(0, Math.round((ms / 3_600_000 - (s.break_minutes ?? 0) / 60) * 100) / 100);
  const name = s.first_name ? `${s.preferred_name || s.first_name} ${s.last_name}` : null;
  return {
    ...s,
    hours,
    employee_name: name,
    estimated_cost_cents:
      s.pay_type === 'hourly' && s.pay_rate_cents ? Math.round(hours * s.pay_rate_cents) : null,
  };
}
