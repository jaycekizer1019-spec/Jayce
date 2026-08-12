/**
 * Seeds a realistic demo company: staff, W-4s, months of time history,
 * a published schedule, linked bank accounts, and settled pay runs.
 *
 * Safe to re-run — it wipes the demo tables first.
 *   npm run seed
 */
import 'dotenv/config';
import { db, migrate, getCompany } from './db.js';
import { createUser, findUserByEmail } from './auth.js';
import { id, now } from './lib/util.js';
import { computePaycheck } from './services/payrollEngine.js';
import { SANDBOX_INSTITUTIONS } from './services/bank/sandboxProvider.js';

migrate();

const DEMO_EMAIL = process.env.SEED_EMAIL ?? 'admin@aurumpayroll.test';
const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'aurum1234';

// Deterministic PRNG so reseeding produces the same demo every time.
let seedState = 20250801;
function rand() {
  seedState = (seedState * 1103515245 + 12345) & 0x7fffffff;
  return seedState / 0x7fffffff;
}
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (min, max) => min + rand() * (max - min);

const STAFF = [
  ['Marcus', 'Reyes', 'Operations', 'Operations Director', 'salary', 14500000, 'TX', 'married_joint'],
  ['Priya', 'Raman', 'Engineering', 'Staff Engineer', 'salary', 18200000, 'CA', 'single'],
  ['Devon', 'Clarke', 'Engineering', 'Software Engineer', 'salary', 13400000, 'NY', 'single'],
  ['Sofia', 'Alvarez', 'Finance', 'Controller', 'salary', 15600000, 'IL', 'married_joint'],
  ['Amara', 'Okonkwo', 'People', 'HR Manager', 'salary', 11800000, 'GA', 'head_of_household'],
  ['Jonas', 'Whitfield', 'Warehouse', 'Warehouse Lead', 'hourly', 3450, 'TX', 'single'],
  ['Tia', 'Brennan', 'Warehouse', 'Fulfillment Associate', 'hourly', 2450, 'TX', 'single'],
  ['Luis', 'Fontaine', 'Warehouse', 'Fulfillment Associate', 'hourly', 2375, 'TX', 'married_joint'],
  ['Hana', 'Kobayashi', 'Support', 'Support Specialist', 'hourly', 2850, 'NJ', 'single'],
  ['Elena', 'Petrova', 'Support', 'Support Lead', 'hourly', 3325, 'NJ', 'married_joint'],
  ['Rashad', 'Bell', 'Field Ops', 'Field Technician', 'hourly', 3150, 'PA', 'single'],
  ['Nora', 'Lindqvist', 'Field Ops', 'Field Technician', 'hourly', 3075, 'PA', 'head_of_household'],
  ['Kai', 'Moreno', 'Sales', 'Account Executive', 'salary', 9800000, 'CO', 'single'],
  ['Imani', 'Foster', 'Sales', 'Sales Manager', 'salary', 12600000, 'CO', 'married_joint'],
  ['Theo', 'Vance', 'Engineering', 'Contract Designer', 'hourly', 8500, 'WA', 'single'],
];

const AVATAR_SEEDS = ['aurora', 'nova', 'flux', 'orbit', 'vertex', 'quartz', 'cinder', 'zephyr'];
const LOCATIONS = ['Austin HQ', 'Remote', 'Denver Hub', 'Newark Depot'];

console.log('Seeding Aurum Payroll demo data…');

// ── reset ──────────────────────────────────────────────────────────────────
db.exec(`
  DELETE FROM payments;
  DELETE FROM paychecks;
  DELETE FROM pay_runs;
  DELETE FROM time_entries;
  DELETE FROM shifts;
  DELETE FROM time_off_requests;
  DELETE FROM deductions;
  DELETE FROM bank_accounts;
  DELETE FROM funding_accounts;
  DELETE FROM tax_profiles;
  DELETE FROM employees;
  DELETE FROM audit_log;
`);

// ── company ────────────────────────────────────────────────────────────────
db.prepare(`
  UPDATE company SET legal_name = ?, dba = ?, ein = ?, address_line1 = ?, city = ?, state = ?,
    postal_code = ?, phone = ?, pay_frequency = 'biweekly', overtime_threshold = 40,
    overtime_multiplier = 1.5, suta_rate = 0.027, suta_wage_base = 900000, updated_at = ?
  WHERE id = 1`).run(
  'Northwind Logistics, LLC', 'Northwind', '84-3921754', '4400 Congress Ave, Suite 900',
  'Austin', 'TX', '78701', '(512) 555-0142', now()
);

// ── admin user ─────────────────────────────────────────────────────────────
if (!findUserByEmail(DEMO_EMAIL)) {
  createUser({ email: DEMO_EMAIL, password: DEMO_PASSWORD, fullName: 'Avery Quinn', role: 'owner' });
  console.log(`  • owner account  ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
}

// ── employees, W-4s, deductions, bank accounts ─────────────────────────────
const insertEmployee = db.prepare(`
  INSERT INTO employees (id, employee_number, first_name, last_name, email, phone, avatar_seed,
    status, worker_type, job_title, department, location, hired_on, pay_type, pay_rate_cents,
    standard_hours, exempt_from_ot, address_line1, city, state, postal_code, created_at, updated_at)
  VALUES (@id, @employee_number, @first_name, @last_name, @email, @phone, @avatar_seed,
    @status, @worker_type, @job_title, @department, @location, @hired_on, @pay_type, @pay_rate_cents,
    @standard_hours, @exempt_from_ot, @address_line1, @city, @state, @postal_code, @created_at, @updated_at)`);

const insertTax = db.prepare(`
  INSERT INTO tax_profiles (employee_id, ssn_last4, filing_status, multiple_jobs, dependents_cents,
    other_income_cents, deductions_cents, extra_withholding_cents, state_code, state_allowances,
    state_extra_cents, exempt_federal, exempt_state, w4_signed_on, updated_at)
  VALUES (@employee_id, @ssn_last4, @filing_status, 0, @dependents_cents, 0, 0,
    @extra_withholding_cents, @state_code, @state_allowances, 0, 0, 0, @w4_signed_on, @updated_at)`);

const insertDeduction = db.prepare(`
  INSERT INTO deductions (id, employee_id, label, kind, calc, amount_cents, percent, active, created_at)
  VALUES (@id, @employee_id, @label, @kind, @calc, @amount_cents, @percent, 1, @created_at)`);

const insertBank = db.prepare(`
  INSERT INTO bank_accounts (id, employee_id, institution_name, account_last4, routing_last4,
    account_type, external_token, split_type, split_value, status, created_at)
  VALUES (@id, @employee_id, @institution_name, @account_last4, @routing_last4,
    @account_type, @external_token, 'remainder', 100, 'verified', @created_at)`);

const employees = [];
const ts = now();

db.transaction(() => {
  STAFF.forEach(([first, last, dept, title, payType, rate, state, filing], index) => {
    const employeeId = id();
    const isContractor = title.startsWith('Contract');
    const hiredYear = 2019 + Math.floor(rand() * 6);

    insertEmployee.run({
      id: employeeId,
      employee_number: `E-${1001 + index}`,
      first_name: first,
      last_name: last,
      email: `${first.toLowerCase()}.${last.toLowerCase()}@northwind.test`,
      phone: `(512) 555-0${100 + index}`,
      avatar_seed: AVATAR_SEEDS[index % AVATAR_SEEDS.length],
      status: 'active',
      worker_type: isContractor ? '1099' : 'w2',
      job_title: title,
      department: dept,
      location: pick(LOCATIONS),
      hired_on: `${hiredYear}-0${1 + Math.floor(rand() * 9)}-1${Math.floor(rand() * 9)}`,
      pay_type: payType,
      pay_rate_cents: rate,
      standard_hours: 40,
      exempt_from_ot: payType === 'salary' ? 1 : 0,
      address_line1: `${100 + Math.floor(rand() * 800)} ${pick(['Oak', 'Cedar', 'Lark', 'Vine', 'Mesa'])} St`,
      city: pick(['Austin', 'Round Rock', 'Denver', 'Newark', 'Philadelphia']),
      state,
      postal_code: String(70000 + Math.floor(rand() * 20000)),
      created_at: ts,
      updated_at: ts,
    });

    insertTax.run({
      employee_id: employeeId,
      ssn_last4: String(1000 + Math.floor(rand() * 8999)).slice(-4),
      filing_status: filing,
      dependents_cents: filing === 'married_joint' && rand() > 0.4 ? 400000 : 0,
      extra_withholding_cents: rand() > 0.85 ? 5000 : 0,
      state_code: state,
      state_allowances: state === 'IL' || state === 'GA' ? 1 : 0,
      w4_signed_on: `${hiredYear}-01-15`,
      updated_at: ts,
    });

    if (!isContractor) {
      // 401(k) for salaried staff, health premium for everyone.
      if (payType === 'salary') {
        insertDeduction.run({
          id: id(), employee_id: employeeId, label: '401(k)', kind: 'pretax',
          calc: 'percent_gross', amount_cents: 0, percent: Math.round(between(3, 8)),
          created_at: ts,
        });
        insertDeduction.run({
          id: id(), employee_id: employeeId, label: '401(k) match', kind: 'employer_match',
          calc: 'percent_gross', amount_cents: 0, percent: 3, created_at: ts,
        });
      }
      insertDeduction.run({
        id: id(), employee_id: employeeId, label: 'Health premium', kind: 'pretax',
        calc: 'fixed', amount_cents: Math.round(between(8000, 22000)), percent: 0, created_at: ts,
      });

      // Most people have direct deposit set up; leave a couple on paper checks
      // so the "missing bank account" path is visible in the demo.
      if (index % 7 !== 3) {
        const inst = SANDBOX_INSTITUTIONS[index % SANDBOX_INSTITUTIONS.length];
        insertBank.run({
          id: id(), employee_id: employeeId, institution_name: inst.name,
          account_last4: String(1000 + Math.floor(rand() * 8999)).slice(-4),
          routing_last4: inst.routing.slice(-4), account_type: 'checking',
          external_token: `access-sandbox-seed-${employeeId}`, created_at: ts,
        });
      }
    }

    employees.push({ id: employeeId, first, last, payType, rate, dept, isContractor });
  });
})();

console.log(`  • ${employees.length} employees with W-4s, deductions, and bank accounts`);

// ── funding account ────────────────────────────────────────────────────────
db.prepare(`
  INSERT INTO funding_accounts (id, provider, institution_name, nickname, account_last4, routing_last4,
    account_type, external_token, status, balance_cents, is_primary, connected_at, created_at)
  VALUES (?, 'sandbox', ?, ?, ?, ?, 'checking', ?, 'verified', ?, 1, ?, ?)`).run(
  id(), 'Chase', 'Northwind Operating', '4471', '0021',
  'access-sandbox-seed-funding', 48_500_00 * 10, ts, ts
);
console.log('  • funding account linked (sandbox)');

// ── time entries: 10 weeks of history ──────────────────────────────────────
const insertTime = db.prepare(`
  INSERT INTO time_entries (id, employee_id, work_date, clock_in, clock_out, break_minutes,
    hours, category, note, approved, created_at, updated_at)
  VALUES (@id, @employee_id, @work_date, @clock_in, @clock_out, @break_minutes,
    @hours, @category, @note, @approved, @created_at, @updated_at)`);

const today = new Date();
const HISTORY_WEEKS = 10;
let timeCount = 0;

db.transaction(() => {
  for (let dayOffset = HISTORY_WEEKS * 7; dayOffset >= 0; dayOffset--) {
    const d = new Date(today);
    d.setDate(d.getDate() - dayOffset);
    const dow = d.getDay();
    if (dow === 0 || dow === 6) continue;

    const workDate = d.toISOString().slice(0, 10);
    const isFuture = d > today;
    if (isFuture) continue;

    for (const emp of employees) {
      if (emp.payType === 'salary' && !emp.isContractor) {
        // Salaried staff still log hours for visibility, at a steady 8/day.
        insertTime.run(entry(emp.id, workDate, 9, 8, 30, 'regular', dayOffset > 3));
        timeCount += 1;
        continue;
      }
      if (rand() < 0.06) continue; // occasional day off

      const startHour = 7 + Math.floor(rand() * 3);
      // Warehouse and field crews pick up overtime on Thursdays and Fridays.
      const long = (dow === 4 || dow === 5) && rand() < 0.35;
      const hours = long ? between(9.5, 11) : between(7.5, 8.5);
      insertTime.run(entry(emp.id, workDate, startHour, hours, 30, 'regular', dayOffset > 3));
      timeCount += 1;
    }
  }
})();

function entry(employeeId, workDate, startHour, hours, breakMinutes, category, approved) {
  const clockIn = new Date(`${workDate}T${String(startHour).padStart(2, '0')}:00:00Z`);
  const clockOut = new Date(clockIn.getTime() + (hours + breakMinutes / 60) * 3_600_000);
  return {
    id: id(), employee_id: employeeId, work_date: workDate,
    clock_in: clockIn.toISOString(), clock_out: clockOut.toISOString(),
    break_minutes: breakMinutes, hours: Math.round(hours * 100) / 100,
    category, note: null, approved: approved ? 1 : 0,
    created_at: ts, updated_at: ts,
  };
}

console.log(`  • ${timeCount} time entries across ${HISTORY_WEEKS} weeks`);

// ── schedule: three weeks forward ──────────────────────────────────────────
const insertShift = db.prepare(`
  INSERT INTO shifts (id, employee_id, title, starts_at, ends_at, break_minutes, location,
    color, note, status, series_id, created_at, updated_at)
  VALUES (@id, @employee_id, @title, @starts_at, @ends_at, @break_minutes, @location,
    @color, @note, @status, NULL, @created_at, @updated_at)`);

const SHIFT_COLORS = ['#6366f1', '#06b6d4', '#f59e0b', '#ec4899', '#10b981', '#8b5cf6'];
const SHIFT_TEMPLATES = [
  { title: 'Opening', start: 6, hours: 8 },
  { title: 'Mid', start: 9, hours: 8 },
  { title: 'Closing', start: 14, hours: 8 },
  { title: 'Night', start: 22, hours: 8 },
];

let shiftCount = 0;
db.transaction(() => {
  for (let dayOffset = -7; dayOffset <= 21; dayOffset++) {
    const d = new Date(today);
    d.setDate(d.getDate() + dayOffset);
    const dow = d.getDay();
    if (dow === 0) continue;

    const dateStr = d.toISOString().slice(0, 10);
    const hourly = employees.filter((e) => e.payType === 'hourly');

    for (const emp of hourly) {
      if (rand() < 0.25) continue;
      const template = pick(SHIFT_TEMPLATES);
      const startsAt = new Date(`${dateStr}T${String(template.start).padStart(2, '0')}:00:00Z`);
      const endsAt = new Date(startsAt.getTime() + template.hours * 3_600_000);

      insertShift.run({
        id: id(), employee_id: emp.id,
        title: `${template.title} — ${emp.dept}`,
        starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(),
        break_minutes: 30, location: pick(LOCATIONS),
        color: SHIFT_COLORS[shiftCount % SHIFT_COLORS.length],
        note: null,
        status: dayOffset < 0 ? 'completed' : 'published',
        created_at: ts, updated_at: ts,
      });
      shiftCount += 1;
    }

    // A couple of unassigned shifts so the "open shift" state is visible.
    if (dayOffset > 0 && rand() < 0.3) {
      const startsAt = new Date(`${dateStr}T16:00:00Z`);
      insertShift.run({
        id: id(), employee_id: null, title: 'Open — Warehouse cover',
        starts_at: startsAt.toISOString(),
        ends_at: new Date(startsAt.getTime() + 6 * 3_600_000).toISOString(),
        break_minutes: 0, location: 'Austin HQ', color: '#64748b',
        note: 'Needs coverage', status: 'published', created_at: ts, updated_at: ts,
      });
      shiftCount += 1;
    }
  }
})();
console.log(`  • ${shiftCount} scheduled shifts`);

// ── time off ───────────────────────────────────────────────────────────────
const insertPto = db.prepare(`
  INSERT INTO time_off_requests (id, employee_id, kind, start_date, end_date, hours_per_day,
    reason, status, created_at)
  VALUES (@id, @employee_id, @kind, @start_date, @end_date, 8, @reason, @status, @created_at)`);

const PTO_REASONS = ['Family trip', 'Medical appointment', 'Personal day', 'Moving', 'Wedding'];
db.transaction(() => {
  for (let i = 0; i < 6; i++) {
    const emp = pick(employees);
    const start = new Date(today);
    start.setDate(start.getDate() + Math.floor(between(2, 30)));
    const end = new Date(start);
    end.setDate(end.getDate() + Math.floor(between(0, 4)));
    insertPto.run({
      id: id(), employee_id: emp.id, kind: pick(['pto', 'pto', 'sick']),
      start_date: start.toISOString().slice(0, 10),
      end_date: end.toISOString().slice(0, 10),
      reason: pick(PTO_REASONS),
      status: i < 3 ? 'pending' : 'approved',
      created_at: ts,
    });
  }
})();
console.log('  • 6 time-off requests');

// ── historical pay runs ────────────────────────────────────────────────────
const company = getCompany();
const insertRun = db.prepare(`
  INSERT INTO pay_runs (id, label, period_start, period_end, pay_date, pay_frequency, status,
    funding_account_id, total_gross_cents, total_net_cents, total_ee_tax_cents, total_er_tax_cents,
    total_deduction_cents, total_cost_cents, approved_at, submitted_at, created_at, updated_at)
  VALUES (@id, @label, @period_start, @period_end, @pay_date, @pay_frequency, 'paid',
    @funding_account_id, @total_gross_cents, @total_net_cents, @total_ee_tax_cents, @total_er_tax_cents,
    @total_deduction_cents, @total_cost_cents, @approved_at, @submitted_at, @created_at, @updated_at)`);

const insertCheck = db.prepare(`
  INSERT INTO paychecks (id, pay_run_id, employee_id, check_number,
    regular_hours, overtime_hours, doubletime_hours, pto_hours, holiday_hours,
    regular_cents, overtime_cents, doubletime_cents, pto_cents, holiday_cents,
    bonus_cents, reimbursement_cents, gross_cents, pretax_cents, taxable_cents,
    fed_income_cents, social_security_cents, medicare_cents, addl_medicare_cents,
    state_income_cents, sdi_cents, er_social_security_cents, er_medicare_cents,
    er_futa_cents, er_suta_cents, er_benefits_cents, posttax_cents, net_cents,
    employer_cost_cents, payment_method, detail_json, created_at)
  VALUES (@id, @pay_run_id, @employee_id, @check_number,
    @regular_hours, @overtime_hours, @doubletime_hours, @pto_hours, @holiday_hours,
    @regular_cents, @overtime_cents, @doubletime_cents, @pto_cents, @holiday_cents,
    @bonus_cents, @reimbursement_cents, @gross_cents, @pretax_cents, @taxable_cents,
    @fed_income_cents, @social_security_cents, @medicare_cents, @addl_medicare_cents,
    @state_income_cents, @sdi_cents, @er_social_security_cents, @er_medicare_cents,
    @er_futa_cents, @er_suta_cents, @er_benefits_cents, @posttax_cents, @net_cents,
    @employer_cost_cents, @payment_method, @detail_json, @created_at)`);

const insertPayment = db.prepare(`
  INSERT INTO payments (id, paycheck_id, pay_run_id, employee_id, bank_account_id, funding_account_id,
    method, amount_cents, status, trace_number, provider_ref, effective_date, submitted_at,
    settled_at, created_at, updated_at)
  VALUES (@id, @paycheck_id, @pay_run_id, @employee_id, @bank_account_id, @funding_account_id,
    @method, @amount_cents, 'settled', @trace_number, @provider_ref, @effective_date, @submitted_at,
    @settled_at, @created_at, @updated_at)`);

const fundingId = db.prepare('SELECT id FROM funding_accounts LIMIT 1').get().id;
const empRows = db.prepare('SELECT * FROM employees').all();
const ytdAccumulator = new Map();

// Four completed biweekly runs, working backwards from the last closed period.
let checkNumber = 1001;
let runsCreated = 0;

for (let periodIndex = 4; periodIndex >= 1; periodIndex--) {
  const end = new Date(today);
  end.setDate(end.getDate() - (periodIndex - 1) * 14 - 15);
  const start = new Date(end);
  start.setDate(start.getDate() - 13);
  const payDate = new Date(end);
  payDate.setDate(payDate.getDate() + 5);

  const periodStart = start.toISOString().slice(0, 10);
  const periodEnd = end.toISOString().slice(0, 10);
  const payDateStr = payDate.toISOString().slice(0, 10);
  const runId = id();

  const totals = { gross: 0, net: 0, eeTax: 0, erTax: 0, deductions: 0, cost: 0 };
  const checkRows = [];

  for (const employee of empRows) {
    const timeEntries = db
      .prepare('SELECT * FROM time_entries WHERE employee_id = ? AND work_date BETWEEN ? AND ?')
      .all(employee.id, periodStart, periodEnd);
    if (timeEntries.length === 0) continue;

    const taxProfile = db.prepare('SELECT * FROM tax_profiles WHERE employee_id = ?').get(employee.id);
    const deductions = db.prepare('SELECT * FROM deductions WHERE employee_id = ? AND active = 1').all(employee.id);
    const ytd = ytdAccumulator.get(employee.id) ?? { ssWages: 0, medicareWages: 0, futaWages: 0, sutaWages: 0 };

    const r = computePaycheck({ employee, taxProfile, timeEntries, deductions, company, ytd });
    if (r.grossCents <= 0) continue;

    const bank = db.prepare("SELECT * FROM bank_accounts WHERE employee_id = ? AND status='verified' LIMIT 1").get(employee.id);
    const paycheckId = id();

    checkRows.push({
      id: paycheckId, pay_run_id: runId, employee_id: employee.id,
      check_number: String(checkNumber++),
      regular_hours: r.hours.regular, overtime_hours: r.hours.overtime,
      doubletime_hours: r.hours.doubletime, pto_hours: r.hours.pto, holiday_hours: r.hours.holiday,
      regular_cents: r.regularCents, overtime_cents: r.overtimeCents,
      doubletime_cents: r.doubletimeCents, pto_cents: r.ptoCents, holiday_cents: r.holidayCents,
      bonus_cents: r.bonusCents, reimbursement_cents: r.reimbursementCents,
      gross_cents: r.grossCents, pretax_cents: r.preTaxCents, taxable_cents: r.taxableCents,
      fed_income_cents: r.fedIncomeCents, social_security_cents: r.socialSecurityCents,
      medicare_cents: r.medicareCents, addl_medicare_cents: r.addlMedicareCents,
      state_income_cents: r.stateIncomeCents, sdi_cents: r.sdiCents,
      er_social_security_cents: r.erSocialSecurityCents, er_medicare_cents: r.erMedicareCents,
      er_futa_cents: r.erFutaCents, er_suta_cents: r.erSutaCents, er_benefits_cents: r.erBenefitsCents,
      posttax_cents: r.postTaxCents, net_cents: r.netCents, employer_cost_cents: r.employerCostCents,
      payment_method: bank ? 'direct_deposit' : 'check',
      detail_json: JSON.stringify(r.lines), created_at: ts,
      _bankId: bank?.id ?? null,
    });

    ytdAccumulator.set(employee.id, {
      ssWages: ytd.ssWages + r.taxableCents,
      medicareWages: ytd.medicareWages + r.taxableCents,
      futaWages: ytd.futaWages + r.taxableCents,
      sutaWages: ytd.sutaWages + r.taxableCents,
    });

    totals.gross += r.grossCents;
    totals.net += r.netCents;
    totals.eeTax += r.fedIncomeCents + r.socialSecurityCents + r.medicareCents +
      r.addlMedicareCents + r.stateIncomeCents + r.sdiCents;
    totals.erTax += r.erSocialSecurityCents + r.erMedicareCents + r.erFutaCents + r.erSutaCents;
    totals.deductions += r.preTaxCents + r.postTaxCents;
    totals.cost += r.employerCostCents;
  }

  if (checkRows.length === 0) continue;

  db.transaction(() => {
    insertRun.run({
      id: runId,
      label: `Pay period ${periodStart} – ${periodEnd}`,
      period_start: periodStart, period_end: periodEnd, pay_date: payDateStr,
      pay_frequency: 'biweekly', funding_account_id: fundingId,
      total_gross_cents: totals.gross, total_net_cents: totals.net,
      total_ee_tax_cents: totals.eeTax, total_er_tax_cents: totals.erTax,
      total_deduction_cents: totals.deductions, total_cost_cents: totals.cost,
      approved_at: ts, submitted_at: ts, created_at: ts, updated_at: ts,
    });

    for (const row of checkRows) {
      const { _bankId, ...check } = row;
      insertCheck.run(check);
      insertPayment.run({
        id: id(), paycheck_id: check.id, pay_run_id: runId, employee_id: check.employee_id,
        bank_account_id: _bankId, funding_account_id: fundingId,
        method: _bankId ? 'ach' : 'check', amount_cents: check.net_cents,
        trace_number: `0210000${String(checkNumber).padStart(8, '0')}`,
        provider_ref: `ach-sandbox-${check.id}`, effective_date: payDateStr,
        submitted_at: ts, settled_at: ts, created_at: ts, updated_at: ts,
      });
    }

    // Lock the consumed time entries, same as a real approval would.
    db.prepare(`
      UPDATE time_entries SET locked_run_id = ?, approved = 1
      WHERE work_date BETWEEN ? AND ?`).run(runId, periodStart, periodEnd);
  })();

  runsCreated += 1;
}

console.log(`  • ${runsCreated} completed pay runs with settled ACH payments`);

db.prepare(`
  INSERT INTO audit_log (id, actor_email, action, entity, summary, created_at)
  VALUES (?, ?, 'seed.run', 'system', 'Demo dataset generated', ?)`).run(id(), DEMO_EMAIL, now());

console.log(`\nDone. Sign in with ${DEMO_EMAIL} / ${DEMO_PASSWORD}\n`);
