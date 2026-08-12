import { Router } from 'express';
import { db, getCompany } from '../db.js';
import { requireAuth } from '../auth.js';
import { ah, displayName, httpError } from '../lib/util.js';

export const reportsRouter = Router();
reportsRouter.use(requireAuth);

/** Everything the dashboard needs, in one request. */
reportsRouter.get('/dashboard', ah(async (_req, res) => {
  const year = new Date().getFullYear();

  const headcount = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN status = 'onboarding' THEN 1 ELSE 0 END) AS onboarding,
      SUM(CASE WHEN status = 'leave' THEN 1 ELSE 0 END) AS onLeave,
      SUM(CASE WHEN worker_type = '1099' THEN 1 ELSE 0 END) AS contractors
    FROM employees WHERE status <> 'terminated'`).get();

  const ytd = db.prepare(`
    SELECT
      COALESCE(SUM(p.gross_cents), 0) AS gross,
      COALESCE(SUM(p.net_cents), 0) AS net,
      COALESCE(SUM(p.employer_cost_cents), 0) AS cost,
      COALESCE(SUM(p.fed_income_cents + p.social_security_cents + p.medicare_cents
        + p.addl_medicare_cents + p.state_income_cents + p.sdi_cents), 0) AS employeeTax,
      COALESCE(SUM(p.er_social_security_cents + p.er_medicare_cents + p.er_futa_cents + p.er_suta_cents), 0) AS employerTax,
      COALESCE(SUM(p.regular_hours + p.overtime_hours + p.doubletime_hours), 0) AS hours,
      COALESCE(SUM(p.overtime_hours), 0) AS overtimeHours
    FROM paychecks p JOIN pay_runs r ON r.id = p.pay_run_id
    WHERE r.status IN ('approved','funding','paid') AND substr(r.pay_date,1,4) = ?`).get(String(year));

  // Last 12 pay runs, oldest first, for the trend chart.
  const trend = db.prepare(`
    SELECT r.id, r.label, r.pay_date, r.total_gross_cents, r.total_net_cents,
           r.total_er_tax_cents, r.total_cost_cents,
           (SELECT COUNT(*) FROM paychecks p WHERE p.pay_run_id = r.id) AS headcount
    FROM pay_runs r
    WHERE r.status IN ('approved','funding','paid')
    ORDER BY r.pay_date DESC LIMIT 12`).all().reverse();

  const byDepartment = db.prepare(`
    SELECT COALESCE(NULLIF(e.department,''), 'Unassigned') AS department,
           COUNT(DISTINCT e.id) AS headcount,
           COALESCE(SUM(p.gross_cents), 0) AS gross
    FROM employees e
    LEFT JOIN paychecks p ON p.employee_id = e.id
    LEFT JOIN pay_runs r ON r.id = p.pay_run_id AND r.status IN ('approved','funding','paid')
      AND substr(r.pay_date,1,4) = ?
    WHERE e.status <> 'terminated'
    GROUP BY department ORDER BY gross DESC`).all(String(year));

  const upcoming = db.prepare(`
    SELECT id, label, period_start, period_end, pay_date, status, total_net_cents,
      (SELECT COUNT(*) FROM paychecks p WHERE p.pay_run_id = pay_runs.id) AS employee_count
    FROM pay_runs WHERE status IN ('draft','calculated','approved','funding')
    ORDER BY pay_date LIMIT 5`).all();

  const pendingTimeOff = db.prepare(`
    SELECT r.*, e.first_name, e.last_name, e.preferred_name, e.avatar_seed
    FROM time_off_requests r JOIN employees e ON e.id = r.employee_id
    WHERE r.status = 'pending' ORDER BY r.start_date LIMIT 5`).all();

  const clockedIn = db.prepare(`
    SELECT t.id, t.clock_in, e.id AS employee_id, e.first_name, e.last_name,
           e.preferred_name, e.avatar_seed, e.job_title
    FROM time_entries t JOIN employees e ON e.id = t.employee_id
    WHERE t.clock_out IS NULL AND t.clock_in IS NOT NULL ORDER BY t.clock_in`).all();

  const unapprovedHours = db.prepare(
    'SELECT COALESCE(SUM(hours),0) AS h, COUNT(*) AS n FROM time_entries WHERE approved = 0 AND locked_run_id IS NULL'
  ).get();

  const funding = db.prepare("SELECT * FROM funding_accounts WHERE status = 'verified' ORDER BY is_primary DESC").all()
    .map(({ external_token, ...rest }) => rest);

  const inFlight = db.prepare(`
    SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents),0) AS amount
    FROM payments WHERE status IN ('queued','submitted','in_transit')`).get();

  const recentActivity = db.prepare(
    'SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 12'
  ).all();

  res.json({
    year,
    headcount,
    ytd,
    trend,
    byDepartment,
    upcoming,
    pendingTimeOff: pendingTimeOff.map((r) => ({ ...r, display_name: displayName(r) })),
    clockedIn: clockedIn.map((r) => ({ ...r, display_name: displayName(r) })),
    unapprovedHours,
    funding,
    inFlight,
    recentActivity,
  });
}));

/** Payroll register — the line-by-line record for a run. */
reportsRouter.get('/register/:runId', ah(async (req, res) => {
  const run = db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(req.params.runId);
  if (!run) throw httpError(404, 'Pay run not found.');

  const rows = db.prepare(`
    SELECT p.*, e.first_name, e.last_name, e.preferred_name, e.employee_number,
           e.department, e.job_title, e.pay_type, tp.state_code, tp.filing_status
    FROM paychecks p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN tax_profiles tp ON tp.employee_id = e.id
    WHERE p.pay_run_id = ? ORDER BY e.last_name, e.first_name`).all(run.id);

  res.json({
    run,
    company: getCompany(),
    rows: rows.map((r) => ({ ...r, display_name: displayName(r) })),
  });
}));

/** Employer tax liability, grouped by agency and deposit type. */
reportsRouter.get('/tax-liability', ah(async (req, res) => {
  const year = req.query.year ?? String(new Date().getFullYear());

  const quarters = db.prepare(`
    SELECT
      CAST((CAST(substr(r.pay_date, 6, 2) AS INTEGER) + 2) / 3 AS INTEGER) AS quarter,
      COALESCE(SUM(p.taxable_cents), 0) AS taxableWages,
      COALESCE(SUM(p.fed_income_cents), 0) AS fedIncome,
      COALESCE(SUM(p.social_security_cents + p.er_social_security_cents), 0) AS socialSecurity,
      COALESCE(SUM(p.medicare_cents + p.er_medicare_cents + p.addl_medicare_cents), 0) AS medicare,
      COALESCE(SUM(p.er_futa_cents), 0) AS futa,
      COALESCE(SUM(p.er_suta_cents), 0) AS suta,
      COALESCE(SUM(p.state_income_cents), 0) AS stateIncome,
      COALESCE(SUM(p.sdi_cents), 0) AS sdi
    FROM paychecks p JOIN pay_runs r ON r.id = p.pay_run_id
    WHERE r.status IN ('approved','funding','paid') AND substr(r.pay_date,1,4) = ?
    GROUP BY quarter ORDER BY quarter`).all(String(year));

  const byState = db.prepare(`
    SELECT COALESCE(tp.state_code, '—') AS state,
      COALESCE(SUM(p.state_income_cents), 0) AS stateIncome,
      COALESCE(SUM(p.sdi_cents), 0) AS sdi,
      COALESCE(SUM(p.er_suta_cents), 0) AS suta,
      COUNT(DISTINCT p.employee_id) AS employees
    FROM paychecks p
    JOIN pay_runs r ON r.id = p.pay_run_id
    LEFT JOIN tax_profiles tp ON tp.employee_id = p.employee_id
    WHERE r.status IN ('approved','funding','paid') AND substr(r.pay_date,1,4) = ?
    GROUP BY state ORDER BY stateIncome DESC`).all(String(year));

  const totals = quarters.reduce((acc, q) => {
    for (const key of ['taxableWages', 'fedIncome', 'socialSecurity', 'medicare', 'futa', 'suta', 'stateIncome', 'sdi']) {
      acc[key] = (acc[key] ?? 0) + q[key];
    }
    return acc;
  }, {});

  // Form 941 covers federal income tax + both halves of FICA.
  totals.form941 = (totals.fedIncome ?? 0) + (totals.socialSecurity ?? 0) + (totals.medicare ?? 0);
  totals.form940 = totals.futa ?? 0;

  res.json({ year: Number(year), quarters, byState, totals });
}));

/** Per-employee YTD earnings summary — the basis for a W-2. */
reportsRouter.get('/ytd', ah(async (req, res) => {
  const year = req.query.year ?? String(new Date().getFullYear());

  const rows = db.prepare(`
    SELECT e.id, e.employee_number, e.first_name, e.last_name, e.preferred_name,
           e.department, e.job_title, e.worker_type, tp.state_code, tp.ssn_last4, tp.filing_status,
      COALESCE(SUM(p.gross_cents), 0) AS gross,
      COALESCE(SUM(p.pretax_cents), 0) AS pretax,
      COALESCE(SUM(p.taxable_cents), 0) AS taxable,
      COALESCE(SUM(p.fed_income_cents), 0) AS fedIncome,
      COALESCE(SUM(p.social_security_cents), 0) AS socialSecurity,
      COALESCE(SUM(p.medicare_cents + p.addl_medicare_cents), 0) AS medicare,
      COALESCE(SUM(p.state_income_cents), 0) AS stateIncome,
      COALESCE(SUM(p.sdi_cents), 0) AS sdi,
      COALESCE(SUM(p.posttax_cents), 0) AS posttax,
      COALESCE(SUM(p.net_cents), 0) AS net,
      COALESCE(SUM(p.regular_hours + p.overtime_hours + p.doubletime_hours), 0) AS hours,
      COUNT(p.id) AS checks
    FROM employees e
    LEFT JOIN paychecks p ON p.employee_id = e.id
    LEFT JOIN pay_runs r ON r.id = p.pay_run_id AND r.status IN ('approved','funding','paid')
      AND substr(r.pay_date,1,4) = ?
    LEFT JOIN tax_profiles tp ON tp.employee_id = e.id
    GROUP BY e.id
    HAVING checks > 0
    ORDER BY gross DESC`).all(String(year));

  res.json({ year: Number(year), rows: rows.map((r) => ({ ...r, display_name: displayName(r) })) });
}));

/** Labor cost by department over a date range — the scheduling cost view. */
reportsRouter.get('/labor', ah(async (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) throw httpError(400, 'from and to are required.');

  const rows = db.prepare(`
    SELECT COALESCE(NULLIF(e.department,''), 'Unassigned') AS department,
      COUNT(DISTINCT t.employee_id) AS employees,
      COALESCE(SUM(t.hours), 0) AS hours,
      COALESCE(SUM(CASE WHEN e.pay_type = 'hourly' THEN t.hours * e.pay_rate_cents ELSE 0 END), 0) AS estimatedCents
    FROM time_entries t JOIN employees e ON e.id = t.employee_id
    WHERE t.work_date BETWEEN ? AND ?
    GROUP BY department ORDER BY estimatedCents DESC`).all(from, to);

  const daily = db.prepare(`
    SELECT t.work_date AS date, COALESCE(SUM(t.hours),0) AS hours,
      COALESCE(SUM(CASE WHEN e.pay_type = 'hourly' THEN t.hours * e.pay_rate_cents ELSE 0 END),0) AS estimatedCents
    FROM time_entries t JOIN employees e ON e.id = t.employee_id
    WHERE t.work_date BETWEEN ? AND ?
    GROUP BY t.work_date ORDER BY t.work_date`).all(from, to);

  res.json({ from, to, byDepartment: rows, daily });
}));

reportsRouter.get('/audit', ah(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const entries = db.prepare('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?').all(limit);
  res.json({ entries });
}));
