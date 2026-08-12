import { Router } from 'express';
import { z } from 'zod';
import { db, getCompany } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { ah, audit, displayName, httpError, id, now, parse, addDays } from '../lib/util.js';
import { computePaycheck } from '../services/payrollEngine.js';
import { ytdTotals } from './employees.js';
import { PERIODS_PER_YEAR } from '../services/taxEngine.js';

export const payrollRouter = Router();
payrollRouter.use(requireAuth);

// ── pay periods ────────────────────────────────────────────────────────────

/** Suggest the next unpaid period based on company frequency and history. */
payrollRouter.get('/next-period', ah(async (_req, res) => {
  const company = getCompany();
  const last = db.prepare('SELECT period_end FROM pay_runs ORDER BY period_end DESC LIMIT 1').get();

  const start = last ? addDays(last.period_end, 1) : defaultPeriodStart(company.pay_frequency);
  const end = periodEnd(start, company.pay_frequency);
  const payDate = addDays(end, 5);

  res.json({
    periodStart: start,
    periodEnd: end,
    payDate,
    frequency: company.pay_frequency,
    label: `${company.pay_frequency === 'monthly' ? 'Monthly' : 'Pay period'} ${start} – ${end}`,
  });
}));

// ── list & read ────────────────────────────────────────────────────────────

payrollRouter.get('/runs', ah(async (req, res) => {
  const { status, limit = '50' } = req.query;
  const where = status && status !== 'all' ? 'WHERE r.status = @status' : '';
  const runs = db.prepare(`
    SELECT r.*,
      (SELECT COUNT(*) FROM paychecks p WHERE p.pay_run_id = r.id) AS employee_count,
      (SELECT COUNT(*) FROM payments pm WHERE pm.pay_run_id = r.id AND pm.status = 'settled') AS settled_count,
      (SELECT COUNT(*) FROM payments pm WHERE pm.pay_run_id = r.id) AS payment_count
    FROM pay_runs r ${where}
    ORDER BY r.pay_date DESC, r.created_at DESC
    LIMIT @limit`).all({ status, limit: Math.min(Number(limit) || 50, 200) });
  res.json({ runs });
}));

payrollRouter.get('/runs/:id', ah(async (req, res) => {
  const run = db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(req.params.id);
  if (!run) throw httpError(404, 'Pay run not found.');

  const paychecks = db.prepare(`
    SELECT p.*, e.first_name, e.last_name, e.preferred_name, e.avatar_seed,
           e.job_title, e.department, e.pay_type, e.worker_type,
           (SELECT status FROM payments pm WHERE pm.paycheck_id = p.id LIMIT 1) AS payment_status,
           (SELECT trace_number FROM payments pm WHERE pm.paycheck_id = p.id LIMIT 1) AS trace_number
    FROM paychecks p JOIN employees e ON e.id = p.employee_id
    WHERE p.pay_run_id = ?
    ORDER BY e.last_name, e.first_name`).all(req.params.id);

  const payments = db.prepare(`
    SELECT pm.*, e.first_name, e.last_name, e.preferred_name,
           ba.institution_name, ba.account_last4
    FROM payments pm
    JOIN employees e ON e.id = pm.employee_id
    LEFT JOIN bank_accounts ba ON ba.id = pm.bank_account_id
    WHERE pm.pay_run_id = ? ORDER BY e.last_name`).all(req.params.id);

  const funding = run.funding_account_id
    ? db.prepare('SELECT * FROM funding_accounts WHERE id = ?').get(run.funding_account_id)
    : null;

  res.json({
    run,
    paychecks: paychecks.map((p) => ({
      ...p,
      display_name: displayName(p),
      detail: p.detail_json ? JSON.parse(p.detail_json) : null,
    })),
    payments,
    funding,
  });
}));

payrollRouter.get('/paychecks/:id', ah(async (req, res) => {
  const check = db.prepare(`
    SELECT p.*, e.*, p.id AS id, e.id AS employee_id
    FROM paychecks p JOIN employees e ON e.id = p.employee_id WHERE p.id = ?`).get(req.params.id);
  if (!check) throw httpError(404, 'Paycheck not found.');

  const run = db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(check.pay_run_id);
  const company = getCompany();
  const payment = db.prepare('SELECT * FROM payments WHERE paycheck_id = ?').get(check.id);
  const taxProfile = db.prepare('SELECT * FROM tax_profiles WHERE employee_id = ?').get(check.employee_id);

  res.json({
    paycheck: {
      ...check,
      display_name: displayName(check),
      detail: check.detail_json ? JSON.parse(check.detail_json) : null,
    },
    run,
    company,
    payment,
    taxProfile,
    ytd: ytdTotals(check.employee_id, Number(run.pay_date.slice(0, 4))),
  });
}));

// ── create & calculate ─────────────────────────────────────────────────────

const runInput = z.object({
  label: z.string().optional(),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  employeeIds: z.array(z.string()).optional(),
  extras: z
    .record(z.object({
      bonusCents: z.number().int().min(0).default(0),
      reimbursementCents: z.number().int().min(0).default(0),
    }))
    .optional(),
});

payrollRouter.post('/runs', requireRole('manager'), ah(async (req, res) => {
  const body = parse(runInput, req.body);
  if (body.periodEnd < body.periodStart) throw httpError(400, 'Period end must be on or after period start.');

  const company = getCompany();
  const ts = now();
  const runId = id();

  db.prepare(`
    INSERT INTO pay_runs (id, label, period_start, period_end, pay_date, pay_frequency, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)`).run(
    runId,
    body.label || `Pay period ${body.periodStart} – ${body.periodEnd}`,
    body.periodStart, body.periodEnd, body.payDate, company.pay_frequency, ts, ts
  );

  const result = calculateRun(runId, { employeeIds: body.employeeIds, extras: body.extras });

  audit(req, {
    action: 'payrun.create', entity: 'pay_run', entityId: runId,
    summary: `Created pay run for ${body.periodStart} – ${body.periodEnd} (${result.count} employees)`,
  });

  res.status(201).json({ runId, ...result });
}));

/** Recalculate a draft run in place — safe to hit repeatedly while editing time. */
payrollRouter.post('/runs/:id/calculate', requireRole('manager'), ah(async (req, res) => {
  const run = db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(req.params.id);
  if (!run) throw httpError(404, 'Pay run not found.');
  if (!['draft', 'calculated'].includes(run.status)) {
    throw httpError(409, `A ${run.status} pay run cannot be recalculated.`);
  }

  const body = parse(runInput.partial().pick({ employeeIds: true, extras: true }), req.body ?? {});
  const result = calculateRun(req.params.id, body);

  audit(req, { action: 'payrun.calculate', entity: 'pay_run', entityId: req.params.id, summary: `Recalculated (${result.count} employees)` });
  res.json(result);
}));

/**
 * Preview a run without persisting anything — powers the "what will this
 * cost?" panel before you commit.
 */
payrollRouter.post('/preview', ah(async (req, res) => {
  const body = parse(runInput.pick({ periodStart: true, periodEnd: true, employeeIds: true, extras: true }), req.body);
  const company = getCompany();
  const employees = selectEmployees(body.employeeIds);

  const rows = employees.map((employee) => {
    const result = computeFor(employee, body.periodStart, body.periodEnd, company, body.extras?.[employee.id]);
    return {
      employeeId: employee.id,
      name: displayName(employee),
      department: employee.department,
      avatarSeed: employee.avatar_seed,
      payType: employee.pay_type,
      workerType: employee.worker_type,
      ...result,
    };
  });

  res.json({ rows, totals: totalsOf(rows) });
}));

// ── approve / cancel ───────────────────────────────────────────────────────

payrollRouter.post('/runs/:id/approve', requireRole('admin'), ah(async (req, res) => {
  const run = db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(req.params.id);
  if (!run) throw httpError(404, 'Pay run not found.');
  if (run.status !== 'calculated') {
    throw httpError(409, `Only a calculated run can be approved (this one is ${run.status}).`);
  }

  const count = db.prepare('SELECT COUNT(*) AS n FROM paychecks WHERE pay_run_id = ?').get(run.id).n;
  if (count === 0) throw httpError(400, 'This run has no paychecks to approve.');

  const ts = now();
  db.prepare("UPDATE pay_runs SET status = 'approved', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?")
    .run(req.user.id, ts, ts, run.id);

  // Freeze the time entries this run consumed so history can't shift underneath it.
  db.prepare(`
    UPDATE time_entries SET locked_run_id = ?, approved = 1
    WHERE work_date BETWEEN ? AND ? AND locked_run_id IS NULL
      AND employee_id IN (SELECT employee_id FROM paychecks WHERE pay_run_id = ?)`)
    .run(run.id, run.period_start, run.period_end, run.id);

  audit(req, {
    action: 'payrun.approve', entity: 'pay_run', entityId: run.id,
    summary: `Approved ${run.label} — ${(run.total_net_cents / 100).toFixed(2)} net`,
  });

  res.json({ run: db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(run.id) });
}));

payrollRouter.post('/runs/:id/cancel', requireRole('admin'), ah(async (req, res) => {
  const run = db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(req.params.id);
  if (!run) throw httpError(404, 'Pay run not found.');
  if (['paid', 'funding'].includes(run.status)) {
    throw httpError(409, 'Money is already in flight for this run; it cannot be cancelled here.');
  }

  db.prepare("UPDATE pay_runs SET status = 'cancelled', updated_at = ? WHERE id = ?").run(now(), run.id);
  db.prepare('UPDATE time_entries SET locked_run_id = NULL WHERE locked_run_id = ?').run(run.id);
  audit(req, { action: 'payrun.cancel', entity: 'pay_run', entityId: run.id, summary: `Cancelled ${run.label}` });
  res.json({ run: db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(run.id) });
}));

payrollRouter.delete('/runs/:id', requireRole('admin'), ah(async (req, res) => {
  const run = db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(req.params.id);
  if (!run) throw httpError(404, 'Pay run not found.');
  if (run.status !== 'draft' && run.status !== 'cancelled') {
    throw httpError(409, 'Only draft or cancelled runs can be deleted.');
  }
  db.prepare('DELETE FROM pay_runs WHERE id = ?').run(run.id);
  res.json({ deleted: true });
}));

// ── calculation core ───────────────────────────────────────────────────────

function selectEmployees(employeeIds) {
  if (employeeIds?.length) {
    const placeholders = employeeIds.map(() => '?').join(',');
    return db.prepare(`SELECT * FROM employees WHERE id IN (${placeholders})`).all(...employeeIds);
  }
  return db.prepare("SELECT * FROM employees WHERE status IN ('active','leave') ORDER BY last_name").all();
}

function computeFor(employee, periodStart, periodEnd, company, extras) {
  const taxProfile = db.prepare('SELECT * FROM tax_profiles WHERE employee_id = ?').get(employee.id);
  const timeEntries = db
    .prepare('SELECT * FROM time_entries WHERE employee_id = ? AND work_date BETWEEN ? AND ?')
    .all(employee.id, periodStart, periodEnd);
  const deductions = db
    .prepare('SELECT * FROM deductions WHERE employee_id = ? AND active = 1')
    .all(employee.id);

  return computePaycheck({
    employee,
    taxProfile,
    timeEntries,
    deductions,
    company,
    ytd: ytdTotals(employee.id, Number(periodEnd.slice(0, 4))),
    extras: extras ?? {},
  });
}

/**
 * Recompute every paycheck for a run and roll up the totals.
 * Idempotent: existing paychecks for the run are replaced wholesale.
 */
function calculateRun(runId, { employeeIds, extras } = {}) {
  const run = db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(runId);
  const company = getCompany();
  const employees = selectEmployees(employeeIds);

  const insert = db.prepare(`
    INSERT INTO paychecks (
      id, pay_run_id, employee_id, check_number,
      regular_hours, overtime_hours, doubletime_hours, pto_hours, holiday_hours,
      regular_cents, overtime_cents, doubletime_cents, pto_cents, holiday_cents,
      bonus_cents, reimbursement_cents, gross_cents, pretax_cents, taxable_cents,
      fed_income_cents, social_security_cents, medicare_cents, addl_medicare_cents,
      state_income_cents, sdi_cents,
      er_social_security_cents, er_medicare_cents, er_futa_cents, er_suta_cents, er_benefits_cents,
      posttax_cents, net_cents, employer_cost_cents, payment_method, detail_json, created_at
    ) VALUES (
      @id, @pay_run_id, @employee_id, @check_number,
      @regular_hours, @overtime_hours, @doubletime_hours, @pto_hours, @holiday_hours,
      @regular_cents, @overtime_cents, @doubletime_cents, @pto_cents, @holiday_cents,
      @bonus_cents, @reimbursement_cents, @gross_cents, @pretax_cents, @taxable_cents,
      @fed_income_cents, @social_security_cents, @medicare_cents, @addl_medicare_cents,
      @state_income_cents, @sdi_cents,
      @er_social_security_cents, @er_medicare_cents, @er_futa_cents, @er_suta_cents, @er_benefits_cents,
      @posttax_cents, @net_cents, @employer_cost_cents, @payment_method, @detail_json, @created_at
    )`);

  const rows = [];

  const work = db.transaction(() => {
    db.prepare('DELETE FROM paychecks WHERE pay_run_id = ?').run(runId);

    let seq = nextCheckNumber();
    for (const employee of employees) {
      const r = computeFor(employee, run.period_start, run.period_end, company, extras?.[employee.id]);

      const totalHours = r.hours.regular + r.hours.overtime + r.hours.doubletime + r.hours.pto + r.hours.holiday;
      // Skip people with nothing to pay — no zero-dollar checks cluttering the run.
      if (r.grossCents <= 0 && totalHours <= 0 && r.reimbursementCents <= 0) continue;

      const hasBank = db
        .prepare("SELECT COUNT(*) AS n FROM bank_accounts WHERE employee_id = ? AND status = 'verified'")
        .get(employee.id).n > 0;

      const record = {
        id: id(),
        pay_run_id: runId,
        employee_id: employee.id,
        check_number: String(seq++),
        regular_hours: r.hours.regular,
        overtime_hours: r.hours.overtime,
        doubletime_hours: r.hours.doubletime,
        pto_hours: r.hours.pto,
        holiday_hours: r.hours.holiday,
        regular_cents: r.regularCents,
        overtime_cents: r.overtimeCents,
        doubletime_cents: r.doubletimeCents,
        pto_cents: r.ptoCents,
        holiday_cents: r.holidayCents,
        bonus_cents: r.bonusCents,
        reimbursement_cents: r.reimbursementCents,
        gross_cents: r.grossCents,
        pretax_cents: r.preTaxCents,
        taxable_cents: r.taxableCents,
        fed_income_cents: r.fedIncomeCents,
        social_security_cents: r.socialSecurityCents,
        medicare_cents: r.medicareCents,
        addl_medicare_cents: r.addlMedicareCents,
        state_income_cents: r.stateIncomeCents,
        sdi_cents: r.sdiCents,
        er_social_security_cents: r.erSocialSecurityCents,
        er_medicare_cents: r.erMedicareCents,
        er_futa_cents: r.erFutaCents,
        er_suta_cents: r.erSutaCents,
        er_benefits_cents: r.erBenefitsCents,
        posttax_cents: r.postTaxCents,
        net_cents: r.netCents,
        employer_cost_cents: r.employerCostCents,
        payment_method: hasBank ? 'direct_deposit' : 'check',
        detail_json: JSON.stringify(r.lines),
        created_at: now(),
      };

      insert.run(record);
      rows.push({ ...record, name: displayName(employee), department: employee.department });
    }

    const totals = rows.reduce(
      (acc, p) => {
        acc.gross += p.gross_cents;
        acc.net += p.net_cents;
        acc.eeTax += p.fed_income_cents + p.social_security_cents + p.medicare_cents +
                     p.addl_medicare_cents + p.state_income_cents + p.sdi_cents;
        acc.erTax += p.er_social_security_cents + p.er_medicare_cents + p.er_futa_cents + p.er_suta_cents;
        acc.deductions += p.pretax_cents + p.posttax_cents;
        acc.cost += p.employer_cost_cents;
        return acc;
      },
      { gross: 0, net: 0, eeTax: 0, erTax: 0, deductions: 0, cost: 0 }
    );

    db.prepare(`
      UPDATE pay_runs SET status = 'calculated', total_gross_cents = ?, total_net_cents = ?,
        total_ee_tax_cents = ?, total_er_tax_cents = ?, total_deduction_cents = ?,
        total_cost_cents = ?, updated_at = ?
      WHERE id = ?`).run(totals.gross, totals.net, totals.eeTax, totals.erTax, totals.deductions, totals.cost, now(), runId);
  });

  work();

  return {
    count: rows.length,
    run: db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(runId),
    paychecks: rows,
  };
}

function totalsOf(rows) {
  return rows.reduce(
    (acc, r) => {
      acc.grossCents += r.grossCents ?? 0;
      acc.netCents += r.netCents ?? 0;
      acc.employeeTaxCents +=
        (r.fedIncomeCents ?? 0) + (r.socialSecurityCents ?? 0) + (r.medicareCents ?? 0) +
        (r.addlMedicareCents ?? 0) + (r.stateIncomeCents ?? 0) + (r.sdiCents ?? 0);
      acc.employerTaxCents +=
        (r.erSocialSecurityCents ?? 0) + (r.erMedicareCents ?? 0) + (r.erFutaCents ?? 0) + (r.erSutaCents ?? 0);
      acc.employerCostCents += r.employerCostCents ?? 0;
      acc.hours += (r.hours?.regular ?? 0) + (r.hours?.overtime ?? 0) + (r.hours?.doubletime ?? 0);
      return acc;
    },
    { grossCents: 0, netCents: 0, employeeTaxCents: 0, employerTaxCents: 0, employerCostCents: 0, hours: 0 }
  );
}

function nextCheckNumber() {
  const row = db.prepare('SELECT MAX(CAST(check_number AS INTEGER)) AS n FROM paychecks').get();
  return (row?.n ?? 1000) + 1;
}

function defaultPeriodStart(frequency) {
  const d = new Date();
  if (frequency === 'monthly' || frequency === 'semimonthly') {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString().slice(0, 10);
  }
  // Back up to the most recent Monday.
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day - (frequency === 'biweekly' ? 7 : 0));
  return d.toISOString().slice(0, 10);
}

export function periodEnd(start, frequency) {
  const d = new Date(`${start}T00:00:00Z`);
  switch (frequency) {
    case 'weekly':
      d.setUTCDate(d.getUTCDate() + 6);
      break;
    case 'semimonthly':
      // 1st–15th, then 16th–end of month.
      if (d.getUTCDate() <= 15) { d.setUTCDate(15); }
      else { d.setUTCMonth(d.getUTCMonth() + 1, 0); }
      break;
    case 'monthly':
      d.setUTCMonth(d.getUTCMonth() + 1, 0);
      break;
    case 'biweekly':
    default:
      d.setUTCDate(d.getUTCDate() + 13);
  }
  return d.toISOString().slice(0, 10);
}

export { PERIODS_PER_YEAR };
