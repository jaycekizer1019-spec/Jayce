/**
 * Payroll calculation engine.
 *
 * Takes an employee + their time entries for a period and produces a fully
 * itemized paycheck. Pure functions over plain data — no DB access — so the
 * math is unit-testable in isolation (see tests/payroll.test.js).
 */

import {
  PERIODS_PER_YEAR,
  federalIncomeTax,
  socialSecurityTax,
  medicareTax,
  additionalMedicareTax,
  futaTax,
  sutaTax,
  stateTaxes,
} from './taxEngine.js';

/** ISO week key (Mon-anchored) so overtime is computed per FLSA workweek. */
export function workweekKey(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7; // Mon=0
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

/**
 * Bucket raw time entries into regular / overtime / doubletime / pto / holiday.
 * Overtime is evaluated per workweek, which is what the FLSA actually requires —
 * summing the whole period and comparing to 80 hours is a classic wage-and-hour
 * violation.
 */
export function bucketHours(entries, { overtimeThreshold = 40, doubletimeThreshold = null, exemptFromOt = false } = {}) {
  const weeks = new Map();
  let pto = 0;
  let holiday = 0;
  let sick = 0;

  for (const e of entries) {
    const hours = Number(e.hours) || 0;
    if (hours <= 0) continue;

    if (e.category === 'pto') { pto += hours; continue; }
    if (e.category === 'sick') { sick += hours; continue; }
    if (e.category === 'holiday') { holiday += hours; continue; }
    if (e.category === 'unpaid') continue;

    const key = workweekKey(e.work_date);
    weeks.set(key, (weeks.get(key) ?? 0) + hours);
  }

  let regular = 0;
  let overtime = 0;
  let doubletime = 0;

  for (const worked of weeks.values()) {
    if (exemptFromOt) { regular += worked; continue; }

    let remaining = worked;
    if (doubletimeThreshold && remaining > doubletimeThreshold) {
      doubletime += remaining - doubletimeThreshold;
      remaining = doubletimeThreshold;
    }
    if (remaining > overtimeThreshold) {
      overtime += remaining - overtimeThreshold;
      remaining = overtimeThreshold;
    }
    regular += remaining;
  }

  return {
    regular: round2(regular),
    overtime: round2(overtime),
    doubletime: round2(doubletime),
    pto: round2(pto + sick),
    holiday: round2(holiday),
  };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Effective hourly rate in cents.
 * Salaried employees get their annual salary spread over the period; we derive
 * an implied hourly rate so PTO/holiday/OT lines stay coherent.
 */
export function effectiveHourlyCents(employee, frequency) {
  if (employee.pay_type === 'hourly') return employee.pay_rate_cents;
  const weeklyHours = employee.standard_hours > 0 ? employee.standard_hours : 40;
  return employee.pay_rate_cents / (weeklyHours * 52);
}

/** Gross salary allocation for one period. */
export function salaryPeriodCents(employee, frequency) {
  const periods = PERIODS_PER_YEAR[frequency] ?? 26;
  return Math.round(employee.pay_rate_cents / periods);
}

/**
 * Compute one paycheck.
 *
 * @param {object} input
 * @param {object} input.employee     employees row
 * @param {object} input.taxProfile   tax_profiles row (may be undefined)
 * @param {Array}  input.timeEntries  time_entries rows within the period
 * @param {Array}  input.deductions   deductions rows (active)
 * @param {object} input.company      company row
 * @param {object} input.ytd          { ssWages, medicareWages, futaWages, sutaWages } in cents
 * @param {object} [input.extras]     { bonusCents, reimbursementCents }
 */
export function computePaycheck({
  employee,
  taxProfile,
  timeEntries = [],
  deductions = [],
  company,
  ytd = {},
  extras = {},
}) {
  const frequency = company.pay_frequency ?? 'biweekly';
  const tp = taxProfile ?? {};
  const lines = { earnings: [], preTax: [], taxes: [], postTax: [], employer: [] };

  const buckets = bucketHours(timeEntries, {
    overtimeThreshold: company.overtime_threshold ?? 40,
    doubletimeThreshold: company.doubletime_threshold ?? null,
    exemptFromOt: Boolean(employee.exempt_from_ot) || employee.pay_type === 'salary',
  });

  const hourlyCents = effectiveHourlyCents(employee, frequency);
  const otMult = company.overtime_multiplier ?? 1.5;
  const dtMult = company.doubletime_multiplier ?? 2.0;

  // ── earnings ────────────────────────────────────────────────────────────
  let regularCents;
  if (employee.pay_type === 'salary') {
    regularCents = salaryPeriodCents(employee, frequency);
    lines.earnings.push({
      label: 'Salary',
      hours: buckets.regular || employee.standard_hours * weeksInPeriod(frequency),
      rateCents: Math.round(hourlyCents),
      amountCents: regularCents,
    });
  } else {
    regularCents = Math.round(buckets.regular * hourlyCents);
    lines.earnings.push({
      label: 'Regular',
      hours: buckets.regular,
      rateCents: Math.round(hourlyCents),
      amountCents: regularCents,
    });
  }

  const overtimeCents = Math.round(buckets.overtime * hourlyCents * otMult);
  if (buckets.overtime > 0) {
    lines.earnings.push({
      label: `Overtime (${otMult}x)`,
      hours: buckets.overtime,
      rateCents: Math.round(hourlyCents * otMult),
      amountCents: overtimeCents,
    });
  }

  const doubletimeCents = Math.round(buckets.doubletime * hourlyCents * dtMult);
  if (buckets.doubletime > 0) {
    lines.earnings.push({
      label: `Double time (${dtMult}x)`,
      hours: buckets.doubletime,
      rateCents: Math.round(hourlyCents * dtMult),
      amountCents: doubletimeCents,
    });
  }

  // Salaried PTO/holiday is already inside the salary allocation — only
  // hourly workers get a separate paid line, otherwise we'd pay it twice.
  const paysSeparateLeave = employee.pay_type === 'hourly';
  const ptoCents = paysSeparateLeave ? Math.round(buckets.pto * hourlyCents) : 0;
  const holidayCents = paysSeparateLeave ? Math.round(buckets.holiday * hourlyCents) : 0;

  if (ptoCents > 0) {
    lines.earnings.push({ label: 'PTO / Sick', hours: buckets.pto, rateCents: Math.round(hourlyCents), amountCents: ptoCents });
  }
  if (holidayCents > 0) {
    lines.earnings.push({ label: 'Holiday', hours: buckets.holiday, rateCents: Math.round(hourlyCents), amountCents: holidayCents });
  }

  const bonusCents = Math.max(0, Math.round(extras.bonusCents ?? 0));
  if (bonusCents > 0) {
    lines.earnings.push({ label: 'Bonus', hours: 0, rateCents: 0, amountCents: bonusCents });
  }

  // Reimbursements are NOT wages: they're added to net, never taxed.
  const reimbursementCents = Math.max(0, Math.round(extras.reimbursementCents ?? 0));

  const grossCents =
    regularCents + overtimeCents + doubletimeCents + ptoCents + holidayCents + bonusCents;

  // ── contractors: no withholding, no employer tax ────────────────────────
  if (employee.worker_type === '1099') {
    const netCents = grossCents + reimbursementCents;
    return {
      hours: buckets,
      regularCents, overtimeCents, doubletimeCents, ptoCents, holidayCents,
      bonusCents, reimbursementCents,
      grossCents,
      preTaxCents: 0,
      taxableCents: 0,
      fedIncomeCents: 0, socialSecurityCents: 0, medicareCents: 0,
      addlMedicareCents: 0, stateIncomeCents: 0, sdiCents: 0,
      erSocialSecurityCents: 0, erMedicareCents: 0, erFutaCents: 0,
      erSutaCents: 0, erBenefitsCents: 0,
      postTaxCents: 0,
      netCents,
      employerCostCents: grossCents + reimbursementCents,
      lines,
    };
  }

  // ── pre-tax deductions ──────────────────────────────────────────────────
  let preTaxCents = 0;
  let erBenefitsCents = 0;
  const postTaxItems = [];

  for (const d of deductions) {
    if (!d.active) continue;
    const amount =
      d.calc === 'percent_gross'
        ? Math.round(grossCents * (d.percent / 100))
        : Math.round(d.amount_cents);
    if (amount <= 0) continue;

    if (d.kind === 'pretax') {
      preTaxCents += amount;
      lines.preTax.push({ label: d.label, amountCents: amount });
    } else if (d.kind === 'employer_match') {
      erBenefitsCents += amount;
      lines.employer.push({ label: `${d.label} (employer)`, amountCents: amount });
    } else {
      postTaxItems.push({ label: d.label, amountCents: amount });
    }
  }

  // Never let deductions drive taxable wages negative.
  preTaxCents = Math.min(preTaxCents, grossCents);
  const taxableCents = Math.max(0, grossCents - preTaxCents);

  // ── employee taxes ──────────────────────────────────────────────────────
  const fedIncomeCents = federalIncomeTax({
    taxableWageCents: taxableCents,
    filingStatus: tp.filing_status ?? 'single',
    multipleJobs: Boolean(tp.multiple_jobs),
    dependentsCents: tp.dependents_cents ?? 0,
    otherIncomeCents: tp.other_income_cents ?? 0,
    deductionsCents: tp.deductions_cents ?? 0,
    extraCents: tp.extra_withholding_cents ?? 0,
    frequency,
    exempt: Boolean(tp.exempt_federal),
  });

  const socialSecurityCents = socialSecurityTax(taxableCents, ytd.ssWages ?? 0);
  const medicareCents = medicareTax(taxableCents);
  const addlMedicareCents = additionalMedicareTax(taxableCents, ytd.medicareWages ?? 0);

  const { stateIncomeCents, sdiCents } = stateTaxes({
    taxableWageCents: taxableCents,
    stateCode: tp.state_code ?? employee.state ?? 'TX',
    filingStatus: tp.filing_status ?? 'single',
    allowances: tp.state_allowances ?? 0,
    extraCents: tp.state_extra_cents ?? 0,
    frequency,
    exempt: Boolean(tp.exempt_state),
  });

  if (fedIncomeCents) lines.taxes.push({ label: 'Federal income tax', amountCents: fedIncomeCents });
  if (socialSecurityCents) lines.taxes.push({ label: 'Social Security', amountCents: socialSecurityCents });
  if (medicareCents) lines.taxes.push({ label: 'Medicare', amountCents: medicareCents });
  if (addlMedicareCents) lines.taxes.push({ label: 'Additional Medicare', amountCents: addlMedicareCents });
  if (stateIncomeCents) lines.taxes.push({ label: `State income tax (${tp.state_code ?? '—'})`, amountCents: stateIncomeCents });
  if (sdiCents) lines.taxes.push({ label: 'State disability (SDI)', amountCents: sdiCents });

  // ── employer taxes ──────────────────────────────────────────────────────
  const erSocialSecurityCents = socialSecurityTax(taxableCents, ytd.ssWages ?? 0);
  const erMedicareCents = medicareTax(taxableCents);
  const erFutaCents = futaTax(taxableCents, ytd.futaWages ?? 0);
  const erSutaCents = sutaTax(
    taxableCents,
    ytd.sutaWages ?? 0,
    company.suta_rate ?? 0.027,
    company.suta_wage_base ?? 700000
  );

  lines.employer.push(
    { label: 'Social Security (employer)', amountCents: erSocialSecurityCents },
    { label: 'Medicare (employer)', amountCents: erMedicareCents },
    { label: 'FUTA', amountCents: erFutaCents },
    { label: 'SUTA', amountCents: erSutaCents }
  );

  // ── post-tax deductions & net ───────────────────────────────────────────
  const employeeTaxCents =
    fedIncomeCents + socialSecurityCents + medicareCents + addlMedicareCents + stateIncomeCents + sdiCents;

  let available = taxableCents - employeeTaxCents;
  let postTaxCents = 0;
  for (const item of postTaxItems) {
    const take = Math.max(0, Math.min(item.amountCents, available));
    if (take > 0) {
      postTaxCents += take;
      available -= take;
      lines.postTax.push({ label: item.label, amountCents: take });
    }
  }

  const netCents = Math.max(0, taxableCents - employeeTaxCents - postTaxCents) + reimbursementCents;

  const employerCostCents =
    grossCents + erSocialSecurityCents + erMedicareCents + erFutaCents + erSutaCents +
    erBenefitsCents + reimbursementCents;

  return {
    hours: buckets,
    regularCents, overtimeCents, doubletimeCents, ptoCents, holidayCents,
    bonusCents, reimbursementCents,
    grossCents,
    preTaxCents,
    taxableCents,
    fedIncomeCents,
    socialSecurityCents,
    medicareCents,
    addlMedicareCents,
    stateIncomeCents,
    sdiCents,
    erSocialSecurityCents,
    erMedicareCents,
    erFutaCents,
    erSutaCents,
    erBenefitsCents,
    postTaxCents,
    netCents,
    employerCostCents,
    lines,
  };
}

function weeksInPeriod(frequency) {
  return 52 / (PERIODS_PER_YEAR[frequency] ?? 26);
}

/** Derive decimal hours from a clock in/out pair minus unpaid break. */
export function hoursBetween(clockIn, clockOut, breakMinutes = 0) {
  if (!clockIn || !clockOut) return 0;
  const ms = new Date(clockOut).getTime() - new Date(clockIn).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  const hours = ms / 3_600_000 - (breakMinutes || 0) / 60;
  return Math.max(0, Math.round(hours * 100) / 100);
}
