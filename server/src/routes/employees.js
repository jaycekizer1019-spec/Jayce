import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { ah, audit, displayName, httpError, id, now, parse } from '../lib/util.js';
import { listStates } from '../services/taxEngine.js';

export const employeesRouter = Router();
employeesRouter.use(requireAuth);

const employeeInput = z.object({
  firstName: z.string().min(1, 'First name is required.'),
  lastName: z.string().min(1, 'Last name is required.'),
  preferredName: z.string().optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal('')),
  phone: z.string().optional().nullable(),
  employeeNumber: z.string().optional().nullable(),
  status: z.enum(['active', 'onboarding', 'leave', 'terminated']).default('active'),
  workerType: z.enum(['w2', '1099']).default('w2'),
  jobTitle: z.string().optional().nullable(),
  department: z.string().optional().nullable(),
  location: z.string().optional().nullable(),
  managerId: z.string().optional().nullable(),
  hiredOn: z.string().optional().nullable(),
  terminatedOn: z.string().optional().nullable(),
  payType: z.enum(['hourly', 'salary']).default('hourly'),
  payRateCents: z.number().int().min(0).default(0),
  standardHours: z.number().min(0).max(168).default(40),
  exemptFromOt: z.boolean().default(false),
  addressLine1: z.string().optional().nullable(),
  addressLine2: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
  state: z.string().optional().nullable(),
  postalCode: z.string().optional().nullable(),
});

const taxInput = z.object({
  ssn: z.string().optional().nullable(),
  filingStatus: z.enum(['single', 'married_joint', 'head_of_household']).default('single'),
  multipleJobs: z.boolean().default(false),
  dependentsCents: z.number().int().min(0).default(0),
  otherIncomeCents: z.number().int().min(0).default(0),
  deductionsCents: z.number().int().min(0).default(0),
  extraWithholdingCents: z.number().int().min(0).default(0),
  stateCode: z.string().length(2).default('TX'),
  stateAllowances: z.number().int().min(0).default(0),
  stateExtraCents: z.number().int().min(0).default(0),
  exemptFederal: z.boolean().default(false),
  exemptState: z.boolean().default(false),
  w4SignedOn: z.string().optional().nullable(),
});

const AVATAR_SEEDS = ['aurora', 'nova', 'flux', 'orbit', 'vertex', 'quartz', 'cinder', 'zephyr'];

// ── list & search ──────────────────────────────────────────────────────────

employeesRouter.get('/', ah(async (req, res) => {
  const { q, status, department, limit = '200', offset = '0' } = req.query;

  const where = [];
  const params = {};
  if (status && status !== 'all') { where.push('e.status = @status'); params.status = status; }
  if (department && department !== 'all') { where.push('e.department = @department'); params.department = department; }
  if (q) {
    where.push(`(
      e.first_name LIKE @q OR e.last_name LIKE @q OR e.email LIKE @q
      OR e.job_title LIKE @q OR e.department LIKE @q OR e.employee_number LIKE @q
    )`);
    params.q = `%${q}%`;
  }

  const sql = `
    SELECT e.*,
           tp.state_code, tp.filing_status, tp.ssn_last4,
           (SELECT COUNT(*) FROM bank_accounts ba
             WHERE ba.employee_id = e.id AND ba.status = 'verified') AS verified_accounts
    FROM employees e
    LEFT JOIN tax_profiles tp ON tp.employee_id = e.id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY e.status = 'terminated', e.last_name, e.first_name
    LIMIT @limit OFFSET @offset`;

  const rows = db.prepare(sql).all({
    ...params,
    limit: Math.min(Number(limit) || 200, 500),
    offset: Number(offset) || 0,
  });

  res.json({ employees: rows.map(withDisplay) });
}));

employeesRouter.get('/meta', (_req, res) => {
  const departments = db
    .prepare("SELECT DISTINCT department FROM employees WHERE department IS NOT NULL AND department <> '' ORDER BY department")
    .all()
    .map((r) => r.department);
  const locations = db
    .prepare("SELECT DISTINCT location FROM employees WHERE location IS NOT NULL AND location <> '' ORDER BY location")
    .all()
    .map((r) => r.location);
  res.json({ departments, locations, states: listStates() });
});

// ── single employee ────────────────────────────────────────────────────────

employeesRouter.get('/:id', ah(async (req, res) => {
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  if (!employee) throw httpError(404, 'Employee not found.');

  const taxProfile = db.prepare('SELECT * FROM tax_profiles WHERE employee_id = ?').get(employee.id);
  const deductions = db
    .prepare('SELECT * FROM deductions WHERE employee_id = ? ORDER BY created_at')
    .all(employee.id);
  const bankAccounts = db
    .prepare('SELECT * FROM bank_accounts WHERE employee_id = ? ORDER BY created_at')
    .all(employee.id);
  const manager = employee.manager_id
    ? db.prepare('SELECT id, first_name, last_name, job_title FROM employees WHERE id = ?').get(employee.manager_id)
    : null;

  const recentChecks = db
    .prepare(`
      SELECT p.*, r.label AS run_label, r.pay_date, r.period_start, r.period_end
      FROM paychecks p JOIN pay_runs r ON r.id = p.pay_run_id
      WHERE p.employee_id = ?
      ORDER BY r.pay_date DESC LIMIT 12`)
    .all(employee.id);

  res.json({
    employee: withDisplay(employee),
    taxProfile,
    deductions,
    bankAccounts,
    manager,
    recentChecks,
    ytd: ytdTotals(employee.id),
  });
}));

employeesRouter.post('/', requireRole('manager'), ah(async (req, res) => {
  const body = parse(employeeInput, req.body);
  const ts = now();
  const employeeId = id();

  const record = {
    id: employeeId,
    employee_number: body.employeeNumber || nextEmployeeNumber(),
    first_name: body.firstName,
    last_name: body.lastName,
    preferred_name: body.preferredName || null,
    email: body.email || null,
    phone: body.phone || null,
    avatar_seed: AVATAR_SEEDS[Math.floor(Math.random() * AVATAR_SEEDS.length)],
    status: body.status,
    worker_type: body.workerType,
    job_title: body.jobTitle || null,
    department: body.department || null,
    location: body.location || null,
    manager_id: body.managerId || null,
    hired_on: body.hiredOn || null,
    terminated_on: body.terminatedOn || null,
    pay_type: body.payType,
    pay_rate_cents: body.payRateCents,
    standard_hours: body.standardHours,
    exempt_from_ot: body.exemptFromOt ? 1 : 0,
    address_line1: body.addressLine1 || null,
    address_line2: body.addressLine2 || null,
    city: body.city || null,
    state: body.state || null,
    postal_code: body.postalCode || null,
    created_at: ts,
    updated_at: ts,
  };

  db.prepare(`
    INSERT INTO employees (
      id, employee_number, first_name, last_name, preferred_name, email, phone, avatar_seed,
      status, worker_type, job_title, department, location, manager_id, hired_on, terminated_on,
      pay_type, pay_rate_cents, standard_hours, exempt_from_ot,
      address_line1, address_line2, city, state, postal_code, created_at, updated_at
    ) VALUES (
      @id, @employee_number, @first_name, @last_name, @preferred_name, @email, @phone, @avatar_seed,
      @status, @worker_type, @job_title, @department, @location, @manager_id, @hired_on, @terminated_on,
      @pay_type, @pay_rate_cents, @standard_hours, @exempt_from_ot,
      @address_line1, @address_line2, @city, @state, @postal_code, @created_at, @updated_at
    )`).run(record);

  // Seed an empty tax profile so the W-4 tab always has a row to edit.
  db.prepare(`
    INSERT INTO tax_profiles (employee_id, state_code, updated_at)
    VALUES (?, ?, ?)`).run(employeeId, body.state || 'TX', ts);

  audit(req, {
    action: 'employee.create', entity: 'employee', entityId: employeeId,
    summary: `Added ${record.first_name} ${record.last_name}`,
  });

  res.status(201).json({ employee: withDisplay(db.prepare('SELECT * FROM employees WHERE id = ?').get(employeeId)) });
}));

employeesRouter.put('/:id', requireRole('manager'), ah(async (req, res) => {
  const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Employee not found.');

  const body = parse(employeeInput.partial(), req.body);
  if (body.managerId === req.params.id) {
    throw httpError(400, 'An employee cannot be their own manager.');
  }

  const map = {
    firstName: 'first_name', lastName: 'last_name', preferredName: 'preferred_name',
    email: 'email', phone: 'phone', employeeNumber: 'employee_number', status: 'status',
    workerType: 'worker_type', jobTitle: 'job_title', department: 'department',
    location: 'location', managerId: 'manager_id', hiredOn: 'hired_on',
    terminatedOn: 'terminated_on', payType: 'pay_type', payRateCents: 'pay_rate_cents',
    standardHours: 'standard_hours', exemptFromOt: 'exempt_from_ot',
    addressLine1: 'address_line1', addressLine2: 'address_line2', city: 'city',
    state: 'state', postalCode: 'postal_code',
  };

  const sets = [];
  const params = { id: req.params.id, updated_at: now() };
  for (const [key, column] of Object.entries(map)) {
    if (body[key] === undefined) continue;
    let value = body[key];
    if (key === 'exemptFromOt') value = value ? 1 : 0;
    if (value === '') value = null;
    sets.push(`${column} = @${column}`);
    params[column] = value;
  }

  if (sets.length) {
    db.prepare(`UPDATE employees SET ${sets.join(', ')}, updated_at = @updated_at WHERE id = @id`).run(params);
  }

  audit(req, {
    action: 'employee.update', entity: 'employee', entityId: req.params.id,
    summary: `Updated ${existing.first_name} ${existing.last_name}`,
    meta: { fields: Object.keys(body) },
  });

  res.json({ employee: withDisplay(db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id)) });
}));

employeesRouter.delete('/:id', requireRole('admin'), ah(async (req, res) => {
  const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Employee not found.');

  // Paid history is a legal record — never hard-delete someone who has been paid.
  const paid = db.prepare('SELECT COUNT(*) AS n FROM paychecks WHERE employee_id = ?').get(req.params.id).n;
  if (paid > 0) {
    db.prepare("UPDATE employees SET status = 'terminated', terminated_on = ?, updated_at = ? WHERE id = ?")
      .run(new Date().toISOString().slice(0, 10), now(), req.params.id);
    audit(req, {
      action: 'employee.terminate', entity: 'employee', entityId: req.params.id,
      summary: `Terminated ${existing.first_name} ${existing.last_name} (has ${paid} paychecks on file)`,
    });
    return res.json({
      archived: true,
      message: 'Employee has paycheck history, so they were marked terminated rather than deleted.',
    });
  }

  db.prepare('DELETE FROM employees WHERE id = ?').run(req.params.id);
  audit(req, {
    action: 'employee.delete', entity: 'employee', entityId: req.params.id,
    summary: `Deleted ${existing.first_name} ${existing.last_name}`,
  });
  res.json({ deleted: true });
}));

// ── tax profile (W-4) ──────────────────────────────────────────────────────

employeesRouter.get('/:id/tax', ah(async (req, res) => {
  const profile = db.prepare('SELECT * FROM tax_profiles WHERE employee_id = ?').get(req.params.id);
  if (!profile) throw httpError(404, 'Tax profile not found.');
  res.json({ taxProfile: profile, states: listStates() });
}));

employeesRouter.put('/:id/tax', requireRole('manager'), ah(async (req, res) => {
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  if (!employee) throw httpError(404, 'Employee not found.');

  const body = parse(taxInput, req.body);

  // Only ever persist the last four digits of an SSN. If the client sends a
  // full number we truncate here and the rest is discarded immediately.
  let ssnLast4 = null;
  if (body.ssn) {
    const digits = String(body.ssn).replace(/\D/g, '');
    if (digits.length < 4) throw httpError(400, 'SSN must contain at least 4 digits.');
    ssnLast4 = digits.slice(-4);
  }

  const existing = db.prepare('SELECT * FROM tax_profiles WHERE employee_id = ?').get(req.params.id);
  const record = {
    employee_id: req.params.id,
    ssn_last4: ssnLast4 ?? existing?.ssn_last4 ?? null,
    filing_status: body.filingStatus,
    multiple_jobs: body.multipleJobs ? 1 : 0,
    dependents_cents: body.dependentsCents,
    other_income_cents: body.otherIncomeCents,
    deductions_cents: body.deductionsCents,
    extra_withholding_cents: body.extraWithholdingCents,
    state_code: body.stateCode.toUpperCase(),
    state_allowances: body.stateAllowances,
    state_extra_cents: body.stateExtraCents,
    exempt_federal: body.exemptFederal ? 1 : 0,
    exempt_state: body.exemptState ? 1 : 0,
    w4_signed_on: body.w4SignedOn || existing?.w4_signed_on || null,
    updated_at: now(),
  };

  db.prepare(`
    INSERT INTO tax_profiles (
      employee_id, ssn_last4, filing_status, multiple_jobs, dependents_cents,
      other_income_cents, deductions_cents, extra_withholding_cents, state_code,
      state_allowances, state_extra_cents, exempt_federal, exempt_state, w4_signed_on, updated_at
    ) VALUES (
      @employee_id, @ssn_last4, @filing_status, @multiple_jobs, @dependents_cents,
      @other_income_cents, @deductions_cents, @extra_withholding_cents, @state_code,
      @state_allowances, @state_extra_cents, @exempt_federal, @exempt_state, @w4_signed_on, @updated_at
    )
    ON CONFLICT(employee_id) DO UPDATE SET
      ssn_last4 = excluded.ssn_last4,
      filing_status = excluded.filing_status,
      multiple_jobs = excluded.multiple_jobs,
      dependents_cents = excluded.dependents_cents,
      other_income_cents = excluded.other_income_cents,
      deductions_cents = excluded.deductions_cents,
      extra_withholding_cents = excluded.extra_withholding_cents,
      state_code = excluded.state_code,
      state_allowances = excluded.state_allowances,
      state_extra_cents = excluded.state_extra_cents,
      exempt_federal = excluded.exempt_federal,
      exempt_state = excluded.exempt_state,
      w4_signed_on = excluded.w4_signed_on,
      updated_at = excluded.updated_at`).run(record);

  audit(req, {
    action: 'employee.tax_update', entity: 'employee', entityId: req.params.id,
    summary: `Updated W-4 for ${displayName(employee)}`,
    meta: { filingStatus: record.filing_status, state: record.state_code },
  });

  res.json({ taxProfile: db.prepare('SELECT * FROM tax_profiles WHERE employee_id = ?').get(req.params.id) });
}));

// ── deductions ─────────────────────────────────────────────────────────────

const deductionInput = z.object({
  label: z.string().min(1),
  kind: z.enum(['pretax', 'posttax', 'employer_match']),
  calc: z.enum(['fixed', 'percent_gross']),
  amountCents: z.number().int().min(0).default(0),
  percent: z.number().min(0).max(100).default(0),
  active: z.boolean().default(true),
});

employeesRouter.post('/:id/deductions', requireRole('manager'), ah(async (req, res) => {
  const body = parse(deductionInput, req.body);
  const record = {
    id: id(),
    employee_id: req.params.id,
    label: body.label,
    kind: body.kind,
    calc: body.calc,
    amount_cents: body.calc === 'fixed' ? body.amountCents : 0,
    percent: body.calc === 'percent_gross' ? body.percent : 0,
    active: body.active ? 1 : 0,
    created_at: now(),
  };
  db.prepare(`
    INSERT INTO deductions (id, employee_id, label, kind, calc, amount_cents, percent, active, created_at)
    VALUES (@id, @employee_id, @label, @kind, @calc, @amount_cents, @percent, @active, @created_at)`)
    .run(record);
  audit(req, { action: 'deduction.create', entity: 'employee', entityId: req.params.id, summary: `Added deduction ${body.label}` });
  res.status(201).json({ deduction: record });
}));

employeesRouter.delete('/:id/deductions/:deductionId', requireRole('manager'), ah(async (req, res) => {
  db.prepare('DELETE FROM deductions WHERE id = ? AND employee_id = ?')
    .run(req.params.deductionId, req.params.id);
  audit(req, { action: 'deduction.delete', entity: 'employee', entityId: req.params.id, summary: 'Removed deduction' });
  res.json({ deleted: true });
}));

// ── helpers ────────────────────────────────────────────────────────────────

function withDisplay(emp) {
  if (!emp) return emp;
  return { ...emp, display_name: displayName(emp) };
}

function nextEmployeeNumber() {
  const row = db.prepare("SELECT employee_number FROM employees WHERE employee_number LIKE 'E-%' ORDER BY employee_number DESC LIMIT 1").get();
  const last = row ? parseInt(String(row.employee_number).slice(2), 10) : 1000;
  return `E-${(Number.isFinite(last) ? last : 1000) + 1}`;
}

export function ytdTotals(employeeId, year = new Date().getFullYear()) {
  const row = db.prepare(`
    SELECT
      COALESCE(SUM(p.gross_cents), 0)            AS gross,
      COALESCE(SUM(p.taxable_cents), 0)          AS taxable,
      COALESCE(SUM(p.net_cents), 0)              AS net,
      COALESCE(SUM(p.fed_income_cents), 0)       AS fedIncome,
      COALESCE(SUM(p.social_security_cents), 0)  AS socialSecurity,
      COALESCE(SUM(p.medicare_cents), 0)         AS medicare,
      COALESCE(SUM(p.addl_medicare_cents), 0)    AS addlMedicare,
      COALESCE(SUM(p.state_income_cents), 0)     AS stateIncome,
      COALESCE(SUM(p.sdi_cents), 0)              AS sdi,
      COALESCE(SUM(p.pretax_cents), 0)           AS pretax,
      COALESCE(SUM(p.posttax_cents), 0)          AS posttax,
      COALESCE(SUM(p.regular_hours + p.overtime_hours + p.doubletime_hours), 0) AS hours
    FROM paychecks p
    JOIN pay_runs r ON r.id = p.pay_run_id
    WHERE p.employee_id = ?
      AND r.status IN ('approved','funding','paid')
      AND substr(r.pay_date, 1, 4) = ?`).get(employeeId, String(year));

  return {
    ...row,
    // Wage bases track taxable wages, which is what the caps apply to.
    ssWages: row.taxable,
    medicareWages: row.taxable,
    futaWages: row.taxable,
    sutaWages: row.taxable,
  };
}
