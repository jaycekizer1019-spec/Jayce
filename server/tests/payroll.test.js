import test from 'node:test';
import assert from 'node:assert/strict';

import {
  federalIncomeTax, socialSecurityTax, medicareTax, additionalMedicareTax,
  futaTax, sutaTax, stateTaxes, FICA, FUTA, STATE_TAX,
} from '../src/services/taxEngine.js';
import { bucketHours, computePaycheck, hoursBetween, workweekKey } from '../src/services/payrollEngine.js';
import { isValidRouting } from '../src/routes/banking.js';

const company = {
  pay_frequency: 'biweekly',
  overtime_threshold: 40,
  overtime_multiplier: 1.5,
  doubletime_threshold: null,
  doubletime_multiplier: 2,
  suta_rate: 0.027,
  suta_wage_base: 900000,
};

const hourly = (rateCents, over = {}) => ({
  id: 'e1', pay_type: 'hourly', pay_rate_cents: rateCents, standard_hours: 40,
  exempt_from_ot: 0, worker_type: 'w2', state: 'TX', ...over,
});

const entry = (work_date, hours, category = 'regular') => ({ work_date, hours, category });

// ── FICA ───────────────────────────────────────────────────────────────────

test('social security withholds 6.2% below the wage base', () => {
  assert.equal(socialSecurityTax(200000, 0), 12400); // $2,000 -> $124.00
});

test('social security stops at the annual wage base', () => {
  assert.equal(socialSecurityTax(500000, FICA.socialSecurityWageBase), 0);
});

test('social security taxes only the portion under the base', () => {
  const ytd = FICA.socialSecurityWageBase - 100000; // $1,000 of room left
  assert.equal(socialSecurityTax(300000, ytd), Math.round(100000 * 0.062));
});

test('medicare is 1.45% with no cap', () => {
  assert.equal(medicareTax(1000000), 14500);
  assert.equal(medicareTax(100000000), 1450000);
});

test('additional medicare applies only above $200k YTD', () => {
  assert.equal(additionalMedicareTax(500000, 0), 0);
  // Crossing the threshold mid-period: only the excess is subject.
  const ytd = FICA.additionalMedicareThreshold - 100000;
  assert.equal(additionalMedicareTax(300000, ytd), Math.round(200000 * 0.009));
});

test('FUTA caps at the $7,000 wage base', () => {
  assert.equal(futaTax(500000, 0), Math.round(500000 * FUTA.rate));
  assert.equal(futaTax(500000, FUTA.wageBase), 0);
});

test('SUTA respects the company rate and base', () => {
  assert.equal(sutaTax(100000, 0, 0.03, 900000), 3000);
  assert.equal(sutaTax(100000, 900000, 0.03, 900000), 0);
});

// ── federal income tax ─────────────────────────────────────────────────────

test('federal withholding is zero when wages fall under the standard deduction', () => {
  // $400/biweekly = $10,400/yr, below the $15,000 single adjustment.
  assert.equal(federalIncomeTax({ taxableWageCents: 40000, frequency: 'biweekly' }), 0);
});

test('federal withholding rises with income', () => {
  const low = federalIncomeTax({ taxableWageCents: 200000, frequency: 'biweekly' });
  const high = federalIncomeTax({ taxableWageCents: 500000, frequency: 'biweekly' });
  assert.ok(high > low, 'higher wages should withhold more');
  assert.ok(low > 0);
});

test('married filing jointly withholds less than single at the same wage', () => {
  const single = federalIncomeTax({ taxableWageCents: 400000, filingStatus: 'single' });
  const married = federalIncomeTax({ taxableWageCents: 400000, filingStatus: 'married_joint' });
  assert.ok(married < single);
});

test('dependent credits reduce withholding', () => {
  const base = federalIncomeTax({ taxableWageCents: 400000 });
  const withKids = federalIncomeTax({ taxableWageCents: 400000, dependentsCents: 400000 });
  assert.ok(withKids < base);
});

test('extra withholding is added on top, per period', () => {
  const base = federalIncomeTax({ taxableWageCents: 400000 });
  const extra = federalIncomeTax({ taxableWageCents: 400000, extraCents: 5000 });
  assert.equal(extra, base + 5000);
});

test('an exempt W-4 withholds nothing federally', () => {
  assert.equal(federalIncomeTax({ taxableWageCents: 900000, exempt: true }), 0);
});

test('withholding never goes negative from oversized credits', () => {
  const result = federalIncomeTax({ taxableWageCents: 200000, dependentsCents: 99999999 });
  assert.equal(result, 0);
});

// ── state tax ──────────────────────────────────────────────────────────────

test('no-income-tax states withhold nothing', () => {
  for (const code of ['TX', 'FL', 'WA', 'NV']) {
    assert.equal(stateTaxes({ taxableWageCents: 500000, stateCode: code }).stateIncomeCents, 0, code);
  }
});

test('flat-rate states apply their rate', () => {
  // PA: 3.07% flat, no allowances.
  const { stateIncomeCents } = stateTaxes({ taxableWageCents: 200000, stateCode: 'PA' });
  assert.equal(stateIncomeCents, Math.round(200000 * 0.0307));
});

test('bracketed states are progressive', () => {
  const low = stateTaxes({ taxableWageCents: 150000, stateCode: 'CA' }).stateIncomeCents;
  const high = stateTaxes({ taxableWageCents: 900000, stateCode: 'CA' }).stateIncomeCents;
  assert.ok(high > low * 2, 'CA should bite harder at higher wages');
});

test('California adds SDI, Texas does not', () => {
  assert.ok(stateTaxes({ taxableWageCents: 300000, stateCode: 'CA' }).sdiCents > 0);
  assert.equal(stateTaxes({ taxableWageCents: 300000, stateCode: 'TX' }).sdiCents, 0);
});

/**
 * Guard against the classic bracket-table typo: a cumulative base amount entered
 * an order of magnitude too large silently over-withholds for everyone in that
 * state. No US state income tax approaches 25% at these wages, so an effective
 * rate above that means the table is wrong, not that the math is.
 */
test('no state withholds an implausible share of wages', () => {
  const wages = [100000, 200000, 400000, 700000, 1500000]; // $1k–$15k per period
  for (const [code, cfg] of Object.entries(STATE_TAX)) {
    if (cfg.type === 'none') continue;
    for (const filingStatus of ['single', 'married_joint', 'head_of_household']) {
      for (const wage of wages) {
        const { stateIncomeCents } = stateTaxes({
          taxableWageCents: wage, stateCode: code, filingStatus, frequency: 'biweekly',
        });
        const effective = stateIncomeCents / wage;
        assert.ok(
          effective < 0.25,
          `${code}/${filingStatus} withheld ${(effective * 100).toFixed(1)}% on ${wage} cents — check the bracket table`
        );
      }
    }
  }
});

test('bracket tables are monotonic: more income never means less tax', () => {
  for (const [code, cfg] of Object.entries(STATE_TAX)) {
    if (cfg.type !== 'bracket') continue;
    for (const filingStatus of Object.keys(cfg.brackets)) {
      let previous = -1;
      for (let wage = 50000; wage <= 3000000; wage += 50000) {
        const { stateIncomeCents } = stateTaxes({
          taxableWageCents: wage, stateCode: code, filingStatus, frequency: 'biweekly',
        });
        assert.ok(stateIncomeCents >= previous, `${code}/${filingStatus} tax dropped at ${wage} cents`);
        previous = stateIncomeCents;
      }
    }
  }
});

test('bracket bases line up with the marginal rate below them', () => {
  // Walking the schedule by hand must reproduce each row's stated base.
  for (const [code, cfg] of Object.entries(STATE_TAX)) {
    if (cfg.type !== 'bracket') continue;
    for (const [filingStatus, rows] of Object.entries(cfg.brackets)) {
      for (let i = 1; i < rows.length; i++) {
        const [prevOver, prevBase, prevRate] = rows[i - 1];
        const [over, base] = rows[i];
        const expected = prevBase + (over - prevOver) * prevRate;
        assert.ok(
          Math.abs(expected - base) <= Math.max(200, expected * 0.001),
          `${code}/${filingStatus} row ${i}: base ${base} but the schedule implies ${Math.round(expected)}`
        );
      }
    }
  }
});

test('known state withholding figures land in the right neighborhood', () => {
  // NY single, $134k/yr paid biweekly. Annual NY tax ≈ $6,800, so ≈ $260/period.
  const ny = stateTaxes({ taxableWageCents: 515385, stateCode: 'NY', filingStatus: 'single', frequency: 'biweekly' });
  assert.ok(ny.stateIncomeCents > 20000 && ny.stateIncomeCents < 32000, `NY was ${ny.stateIncomeCents}`);

  // CA single, $182k/yr. Annual ≈ $13.6k, so ≈ $520/period.
  const ca = stateTaxes({ taxableWageCents: 700000, stateCode: 'CA', filingStatus: 'single', frequency: 'biweekly' });
  assert.ok(ca.stateIncomeCents > 40000 && ca.stateIncomeCents < 66000, `CA was ${ca.stateIncomeCents}`);

  // NJ single, $78k/yr. Annual ≈ $2.8k, so ≈ $108/period.
  const nj = stateTaxes({ taxableWageCents: 300000, stateCode: 'NJ', filingStatus: 'single', frequency: 'biweekly' });
  assert.ok(nj.stateIncomeCents > 7000 && nj.stateIncomeCents < 16000, `NJ was ${nj.stateIncomeCents}`);
});

test('an unknown state code withholds nothing rather than throwing', () => {
  assert.deepEqual(stateTaxes({ taxableWageCents: 300000, stateCode: 'ZZ' }), {
    stateIncomeCents: 0, sdiCents: 0,
  });
});

// ── hour bucketing ─────────────────────────────────────────────────────────

test('workweek key anchors to Monday', () => {
  assert.equal(workweekKey('2025-03-05'), '2025-03-03'); // Wed -> Mon
  assert.equal(workweekKey('2025-03-03'), '2025-03-03');
  assert.equal(workweekKey('2025-03-09'), '2025-03-03'); // Sun -> prior Mon
});

test('overtime is computed per workweek, not per pay period', () => {
  // 45h one week, 35h the next. Period total is 80, but 5 hours are still OT.
  const entries = [
    entry('2025-03-03', 9), entry('2025-03-04', 9), entry('2025-03-05', 9),
    entry('2025-03-06', 9), entry('2025-03-07', 9),
    entry('2025-03-10', 7), entry('2025-03-11', 7), entry('2025-03-12', 7),
    entry('2025-03-13', 7), entry('2025-03-14', 7),
  ];
  const b = bucketHours(entries, { overtimeThreshold: 40 });
  assert.equal(b.overtime, 5);
  assert.equal(b.regular, 75);
});

test('doubletime peels off before overtime when configured', () => {
  const entries = [entry('2025-03-03', 14), entry('2025-03-04', 14), entry('2025-03-05', 14),
    entry('2025-03-06', 14)]; // 56h in one week
  const b = bucketHours(entries, { overtimeThreshold: 40, doubletimeThreshold: 48 });
  assert.equal(b.doubletime, 8);  // above 48
  assert.equal(b.overtime, 8);    // 40–48
  assert.equal(b.regular, 40);
});

test('exempt employees accrue no overtime', () => {
  const entries = [entry('2025-03-03', 12), entry('2025-03-04', 12), entry('2025-03-05', 12),
    entry('2025-03-06', 12), entry('2025-03-07', 12)];
  const b = bucketHours(entries, { overtimeThreshold: 40, exemptFromOt: true });
  assert.equal(b.overtime, 0);
  assert.equal(b.regular, 60);
});

test('PTO and holiday hours never count toward overtime', () => {
  const entries = [
    entry('2025-03-03', 8), entry('2025-03-04', 8), entry('2025-03-05', 8), entry('2025-03-06', 8),
    entry('2025-03-07', 8, 'pto'), entry('2025-03-08', 8, 'holiday'),
  ];
  const b = bucketHours(entries, { overtimeThreshold: 40 });
  assert.equal(b.regular, 32);
  assert.equal(b.overtime, 0);
  assert.equal(b.pto, 8);
  assert.equal(b.holiday, 8);
});

test('unpaid time is excluded entirely', () => {
  const b = bucketHours([entry('2025-03-03', 8), entry('2025-03-04', 8, 'unpaid')], {});
  assert.equal(b.regular, 8);
});

// ── clock math ─────────────────────────────────────────────────────────────

test('hoursBetween subtracts the unpaid break', () => {
  assert.equal(hoursBetween('2025-03-03T09:00:00Z', '2025-03-03T17:30:00Z', 30), 8);
});

test('hoursBetween returns 0 for an open or inverted entry', () => {
  assert.equal(hoursBetween('2025-03-03T09:00:00Z', null), 0);
  assert.equal(hoursBetween('2025-03-03T17:00:00Z', '2025-03-03T09:00:00Z'), 0);
});

// ── full paycheck ──────────────────────────────────────────────────────────

test('hourly paycheck: gross, taxes, and net reconcile', () => {
  const entries = Array.from({ length: 10 }, (_, i) =>
    entry(`2025-03-${String(3 + (i < 5 ? i : i + 2)).padStart(2, '0')}`, 8));

  const r = computePaycheck({
    employee: hourly(3000),
    taxProfile: { filing_status: 'single', state_code: 'TX' },
    timeEntries: entries,
    deductions: [],
    company,
    ytd: {},
  });

  assert.equal(r.hours.regular, 80);
  assert.equal(r.grossCents, 240000); // 80h * $30
  assert.equal(r.taxableCents, 240000);

  const totalTax = r.fedIncomeCents + r.socialSecurityCents + r.medicareCents +
    r.addlMedicareCents + r.stateIncomeCents + r.sdiCents;
  assert.equal(r.netCents, r.taxableCents - totalTax);
  assert.ok(r.netCents > 0 && r.netCents < r.grossCents);
});

test('overtime is paid at 1.5x the base rate', () => {
  const entries = [
    entry('2025-03-03', 10), entry('2025-03-04', 10), entry('2025-03-05', 10),
    entry('2025-03-06', 10), entry('2025-03-07', 10),
  ];
  const r = computePaycheck({
    employee: hourly(2000), taxProfile: { state_code: 'TX' },
    timeEntries: entries, deductions: [], company, ytd: {},
  });
  assert.equal(r.hours.regular, 40);
  assert.equal(r.hours.overtime, 10);
  assert.equal(r.regularCents, 80000);   // 40 * $20
  assert.equal(r.overtimeCents, 30000);  // 10 * $30
  assert.equal(r.grossCents, 110000);
});

test('pre-tax deductions reduce taxable wages', () => {
  const entries = [entry('2025-03-03', 40)];
  const base = computePaycheck({
    employee: hourly(5000), taxProfile: { state_code: 'TX' },
    timeEntries: entries, deductions: [], company, ytd: {},
  });
  const with401k = computePaycheck({
    employee: hourly(5000), taxProfile: { state_code: 'TX' },
    timeEntries: entries,
    deductions: [{ label: '401k', kind: 'pretax', calc: 'percent_gross', percent: 10, active: 1 }],
    company, ytd: {},
  });

  assert.equal(with401k.grossCents, base.grossCents);
  assert.equal(with401k.preTaxCents, Math.round(base.grossCents * 0.1));
  assert.equal(with401k.taxableCents, base.grossCents - with401k.preTaxCents);
  assert.ok(with401k.fedIncomeCents < base.fedIncomeCents, 'pre-tax lowers federal withholding');
});

test('post-tax deductions reduce net but not taxable wages', () => {
  const entries = [entry('2025-03-03', 40)];
  const r = computePaycheck({
    employee: hourly(5000), taxProfile: { state_code: 'TX' },
    timeEntries: entries,
    deductions: [{ label: 'Union dues', kind: 'posttax', calc: 'fixed', amount_cents: 5000, active: 1 }],
    company, ytd: {},
  });
  assert.equal(r.taxableCents, r.grossCents);
  assert.equal(r.postTaxCents, 5000);
});

test('deductions can never push net pay below zero', () => {
  const r = computePaycheck({
    employee: hourly(1500), taxProfile: { state_code: 'TX' },
    timeEntries: [entry('2025-03-03', 4)],
    deductions: [{ label: 'Huge', kind: 'posttax', calc: 'fixed', amount_cents: 99999999, active: 1 }],
    company, ytd: {},
  });
  assert.ok(r.netCents >= 0);
});

test('pre-tax deductions cannot exceed gross', () => {
  const r = computePaycheck({
    employee: hourly(2000), taxProfile: { state_code: 'TX' },
    timeEntries: [entry('2025-03-03', 8)],
    deductions: [{ label: 'Overreach', kind: 'pretax', calc: 'fixed', amount_cents: 99999999, active: 1 }],
    company, ytd: {},
  });
  assert.equal(r.taxableCents, 0);
  assert.ok(r.preTaxCents <= r.grossCents);
});

test('salaried pay is the annual rate divided by periods, regardless of hours', () => {
  const salaried = {
    id: 'e2', pay_type: 'salary', pay_rate_cents: 13000000, standard_hours: 40,
    exempt_from_ot: 1, worker_type: 'w2', state: 'TX',
  };
  const r = computePaycheck({
    employee: salaried, taxProfile: { state_code: 'TX' },
    timeEntries: [entry('2025-03-03', 60), entry('2025-03-04', 60)],
    deductions: [], company, ytd: {},
  });
  assert.equal(r.grossCents, Math.round(13000000 / 26));
  assert.equal(r.overtimeCents, 0);
});

test('1099 contractors get no withholding and no employer tax', () => {
  const contractor = hourly(10000, { worker_type: '1099' });
  const r = computePaycheck({
    employee: contractor, taxProfile: { state_code: 'CA' },
    timeEntries: [entry('2025-03-03', 20)], deductions: [], company, ytd: {},
  });
  assert.equal(r.grossCents, 200000);
  assert.equal(r.netCents, 200000);
  assert.equal(r.fedIncomeCents, 0);
  assert.equal(r.socialSecurityCents, 0);
  assert.equal(r.erSocialSecurityCents, 0);
});

test('reimbursements are added to net without being taxed', () => {
  const withoutReimb = computePaycheck({
    employee: hourly(3000), taxProfile: { state_code: 'TX' },
    timeEntries: [entry('2025-03-03', 8)], deductions: [], company, ytd: {},
  });
  const withReimb = computePaycheck({
    employee: hourly(3000), taxProfile: { state_code: 'TX' },
    timeEntries: [entry('2025-03-03', 8)], deductions: [], company, ytd: {},
    extras: { reimbursementCents: 12500 },
  });

  assert.equal(withReimb.grossCents, withoutReimb.grossCents, 'reimbursement is not a wage');
  assert.equal(withReimb.taxableCents, withoutReimb.taxableCents);
  assert.equal(withReimb.netCents, withoutReimb.netCents + 12500);
});

test('employer cost exceeds gross by the employer tax burden', () => {
  const r = computePaycheck({
    employee: hourly(4000), taxProfile: { state_code: 'TX' },
    timeEntries: [entry('2025-03-03', 40)], deductions: [], company, ytd: {},
  });
  const erTaxes = r.erSocialSecurityCents + r.erMedicareCents + r.erFutaCents + r.erSutaCents;
  assert.equal(r.employerCostCents, r.grossCents + erTaxes + r.erBenefitsCents);
  assert.ok(r.employerCostCents > r.grossCents);
});

test('an employee with no hours produces a zero paycheck, not a negative one', () => {
  const r = computePaycheck({
    employee: hourly(3000), taxProfile: { state_code: 'TX' },
    timeEntries: [], deductions: [], company, ytd: {},
  });
  assert.equal(r.grossCents, 0);
  assert.equal(r.netCents, 0);
});

// ── banking ────────────────────────────────────────────────────────────────

test('ABA routing checksum accepts real routing numbers', () => {
  for (const r of ['021000021', '026009593', '121000248', '091000022']) {
    assert.ok(isValidRouting(r), r);
  }
});

test('ABA routing checksum rejects typos and bad lengths', () => {
  assert.ok(!isValidRouting('021000022'));
  assert.ok(!isValidRouting('12345'));
  assert.ok(!isValidRouting('abcdefghi'));
});
