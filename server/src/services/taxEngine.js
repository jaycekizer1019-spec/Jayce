/**
 * Federal & state withholding engine.
 *
 * Implements the IRS Publication 15-T "Percentage Method" for automated payroll
 * systems, using Worksheet 1A (Forms W-4 from 2020 or later).
 *
 * IMPORTANT: the bracket/limit constants below are for TAX_YEAR and must be
 * refreshed every year from IRS Pub 15-T and the relevant state DOR tables.
 * They live in one place on purpose — see `TAX_TABLES` at the bottom.
 *
 * Everything in and out is integer CENTS.
 */

export const TAX_YEAR = 2025;

/** Pay periods per year, by frequency. */
export const PERIODS_PER_YEAR = {
  weekly: 52,
  biweekly: 26,
  semimonthly: 24,
  monthly: 12,
};

// ── FICA ───────────────────────────────────────────────────────────────────

export const FICA = {
  socialSecurityRate: 0.062,
  socialSecurityWageBase: 17610000, // $176,100 (2025)
  medicareRate: 0.0145,
  additionalMedicareRate: 0.009,
  // Additional Medicare kicks in above this YTD wage, withheld regardless of
  // filing status (the employee reconciles on Form 8959).
  additionalMedicareThreshold: 20000000, // $200,000
};

export const FUTA = {
  rate: 0.006, // 0.6% net of the standard 5.4% state credit
  wageBase: 700000, // $7,000
};

// ── Federal income tax: Pub 15-T Worksheet 1A ──────────────────────────────

/**
 * Annual percentage-method tables, STANDARD withholding rate schedules
 * (Step 2 checkbox NOT checked). Amounts in cents.
 * Each row: [overAnnualCents, baseTaxCents, marginalRate]
 */
const FED_STANDARD = {
  single: [
    [0, 0, 0.0],
    [1932500, 0, 0.1],
    [3510000, 157750, 0.12],
    [8377500, 741850, 0.22],
    [16405000, 2508000, 0.24],
    [30590000, 5912400, 0.32],
    [38315000, 8384400, 0.35],
    [92377500, 27306275, 0.37],
  ],
  married_joint: [
    [0, 0, 0.0],
    [3865000, 0, 0.1],
    [7020000, 315500, 0.12],
    [16755000, 1483700, 0.22],
    [32810000, 5016800, 0.24],
    [61180000, 11824800, 0.32],
    [76630000, 16768800, 0.35],
    [113275000, 29594550, 0.37],
  ],
  head_of_household: [
    [0, 0, 0.0],
    [2900000, 0, 0.1],
    [5122500, 222250, 0.12],
    [8177500, 588850, 0.22],
    [16205000, 2354950, 0.24],
    [30390000, 5759350, 0.32],
    [38115000, 8231350, 0.35],
    [92177500, 27153100, 0.37],
  ],
};

/**
 * Multiple-jobs tables (Step 2 checkbox CHECKED) — roughly the standard
 * schedule with every threshold and base halved.
 */
const FED_MULTIPLE = Object.fromEntries(
  Object.entries(FED_STANDARD).map(([status, rows]) => [
    status,
    rows.map(([over, base, rate]) => [Math.round(over / 2), Math.round(base / 2), rate]),
  ])
);

/** Pub 15-T Worksheet 1A line 1c standard-deduction style adjustment. */
const W4_ADJUSTMENT = {
  single: { standard: 1500000, multiple: 0 },
  married_joint: { standard: 3000000, multiple: 0 },
  head_of_household: { standard: 2250000, multiple: 0 },
};

/**
 * Federal income tax withholding for one pay period.
 *
 * @param {object} p
 * @param {number} p.taxableWageCents  Period wages after pre-tax deductions.
 * @param {string} p.filingStatus      single | married_joint | head_of_household
 * @param {boolean} p.multipleJobs     W-4 Step 2(c)
 * @param {number} p.dependentsCents   W-4 Step 3 annual credit
 * @param {number} p.otherIncomeCents  W-4 Step 4(a) annual
 * @param {number} p.deductionsCents   W-4 Step 4(b) annual
 * @param {number} p.extraCents        W-4 Step 4(c) per period
 * @param {string} p.frequency
 * @param {boolean} p.exempt
 * @returns {number} cents to withhold
 */
export function federalIncomeTax({
  taxableWageCents,
  filingStatus = 'single',
  multipleJobs = false,
  dependentsCents = 0,
  otherIncomeCents = 0,
  deductionsCents = 0,
  extraCents = 0,
  frequency = 'biweekly',
  exempt = false,
}) {
  if (exempt) return 0;

  const periods = PERIODS_PER_YEAR[frequency] ?? 26;
  const status = FED_STANDARD[filingStatus] ? filingStatus : 'single';

  // Worksheet 1A, Step 1: adjusted annual wage amount.
  let annualWage = taxableWageCents * periods;
  annualWage += otherIncomeCents;

  const adj = W4_ADJUSTMENT[status];
  const baseAdjustment = multipleJobs ? adj.multiple : adj.standard;
  annualWage -= baseAdjustment;
  annualWage -= deductionsCents;

  if (annualWage < 0) annualWage = 0;

  // Step 2: tentative withholding from the annual schedule.
  const table = multipleJobs ? FED_MULTIPLE[status] : FED_STANDARD[status];
  let annualTax = 0;
  for (let i = table.length - 1; i >= 0; i--) {
    const [over, base, rate] = table[i];
    if (annualWage > over) {
      annualTax = base + (annualWage - over) * rate;
      break;
    }
  }

  // Step 3: subtract dependent/other credits, then de-annualize.
  annualTax -= dependentsCents;
  if (annualTax < 0) annualTax = 0;

  let periodTax = Math.round(annualTax / periods);

  // Step 4: additional per-period withholding requested on the W-4.
  periodTax += extraCents;

  return Math.max(0, periodTax);
}

// ── FICA calculations (YTD aware) ──────────────────────────────────────────

/**
 * Social Security is capped at an annual wage base, so we need YTD context.
 * @returns {number} cents
 */
export function socialSecurityTax(taxableWageCents, ytdSsWagesCents = 0) {
  const remaining = FICA.socialSecurityWageBase - ytdSsWagesCents;
  if (remaining <= 0) return 0;
  const subject = Math.min(taxableWageCents, remaining);
  return Math.round(subject * FICA.socialSecurityRate);
}

/** Medicare has no cap. @returns {number} cents */
export function medicareTax(taxableWageCents) {
  return Math.round(taxableWageCents * FICA.medicareRate);
}

/**
 * Additional Medicare: 0.9% on wages above $200k YTD. Employee only —
 * there is no employer match.
 * @returns {number} cents
 */
export function additionalMedicareTax(taxableWageCents, ytdMedicareWagesCents = 0) {
  const threshold = FICA.additionalMedicareThreshold;
  const endWages = ytdMedicareWagesCents + taxableWageCents;
  if (endWages <= threshold) return 0;
  const subject = Math.min(taxableWageCents, endWages - threshold);
  return Math.round(subject * FICA.additionalMedicareRate);
}

/** Employer FUTA for the period, respecting the $7,000 per-employee base. */
export function futaTax(taxableWageCents, ytdFutaWagesCents = 0) {
  const remaining = FUTA.wageBase - ytdFutaWagesCents;
  if (remaining <= 0) return 0;
  return Math.round(Math.min(taxableWageCents, remaining) * FUTA.rate);
}

/** Employer SUTA — rate and base are per-company, set in settings. */
export function sutaTax(taxableWageCents, ytdSutaWagesCents = 0, rate = 0.027, wageBase = 700000) {
  const remaining = wageBase - ytdSutaWagesCents;
  if (remaining <= 0) return 0;
  return Math.round(Math.min(taxableWageCents, remaining) * rate);
}

// ── State income tax ───────────────────────────────────────────────────────

/**
 * State withholding. Three shapes are supported:
 *   none    — no state income tax
 *   flat    — single rate on taxable wages after a per-allowance exemption
 *   bracket — annualized progressive schedule, same shape as the federal one
 *
 * SDI/PFL (employee-paid disability) is modeled alongside where it applies.
 */
export const STATE_TAX = {
  AK: { name: 'Alaska', type: 'none' },
  FL: { name: 'Florida', type: 'none' },
  NV: { name: 'Nevada', type: 'none' },
  NH: { name: 'New Hampshire', type: 'none' },
  SD: { name: 'South Dakota', type: 'none' },
  TN: { name: 'Tennessee', type: 'none' },
  TX: { name: 'Texas', type: 'none' },
  WA: { name: 'Washington', type: 'none' },
  WY: { name: 'Wyoming', type: 'none' },

  AZ: { name: 'Arizona', type: 'flat', rate: 0.025 },
  CO: { name: 'Colorado', type: 'flat', rate: 0.044 },
  GA: { name: 'Georgia', type: 'flat', rate: 0.0539, allowanceCents: 1200000 },
  ID: { name: 'Idaho', type: 'flat', rate: 0.05695 },
  IL: { name: 'Illinois', type: 'flat', rate: 0.0495, allowanceCents: 277500 },
  IN: { name: 'Indiana', type: 'flat', rate: 0.03, allowanceCents: 100000 },
  KY: { name: 'Kentucky', type: 'flat', rate: 0.04 },
  MI: { name: 'Michigan', type: 'flat', rate: 0.0425, allowanceCents: 560000 },
  NC: { name: 'North Carolina', type: 'flat', rate: 0.0425 },
  PA: { name: 'Pennsylvania', type: 'flat', rate: 0.0307 },
  UT: { name: 'Utah', type: 'flat', rate: 0.0455 },
  MA: { name: 'Massachusetts', type: 'flat', rate: 0.05, allowanceCents: 440000 },
  OH: { name: 'Ohio', type: 'flat', rate: 0.0275 },

  // Bracket rows are [overAnnualCents, cumulativeTaxAtThatThresholdCents, marginalRate].
  // The base column is the tax owed at the bracket floor — getting it wrong by an
  // order of magnitude silently over-withholds, so `tests/payroll.test.js` asserts
  // an effective-rate ceiling on every bracketed state.
  CA: {
    name: 'California',
    type: 'bracket',
    sdiRate: 0.012,
    allowanceCents: 158000,
    brackets: {
      single: [
        [0, 0, 0.01],
        [1075600, 10756, 0.02],
        [2549900, 40242, 0.04],
        [4024500, 99226, 0.06],
        [5586600, 192952, 0.08],
        [7060600, 310872, 0.093],
        [36065900, 3008365, 0.103],
        [43278700, 3751283, 0.113],
        [72131400, 7011638, 0.123],
      ],
      married_joint: [
        [0, 0, 0.01],
        [2151200, 21512, 0.02],
        [5099800, 80484, 0.04],
        [8049000, 198452, 0.06],
        [11173200, 385904, 0.08],
        [14121200, 621744, 0.093],
        [72131800, 6016730, 0.103],
        [86557400, 7502566, 0.113],
        [144262800, 14023276, 0.123],
      ],
      head_of_household: [
        [0, 0, 0.01],
        [2152700, 21527, 0.02],
        [5100000, 80473, 0.04],
        [6574400, 139449, 0.06],
        [8136400, 233169, 0.08],
        [9610700, 351113, 0.093],
        [49049300, 4018903, 0.103],
        [58859300, 5029333, 0.113],
        [98098700, 9463385, 0.123],
      ],
    },
  },
  NY: {
    name: 'New York',
    type: 'bracket',
    allowanceCents: 100000,
    brackets: {
      single: [
        [0, 0, 0.04],
        [850000, 34000, 0.045],
        [1170000, 48400, 0.0525],
        [1390000, 59950, 0.055],
        [8065000, 427075, 0.06],
        [21540000, 1235575, 0.0685],
        [107755000, 7141303, 0.0965],
      ],
      married_joint: [
        [0, 0, 0.04],
        [1715000, 68600, 0.045],
        [2360000, 97625, 0.0525],
        [2790000, 120200, 0.055],
        [16155000, 855275, 0.06],
        [32320000, 1825175, 0.0685],
        [215535000, 14375403, 0.0965],
      ],
      head_of_household: [
        [0, 0, 0.04],
        [1280000, 51200, 0.045],
        [1765000, 73025, 0.0525],
        [2090000, 90088, 0.055],
        [10765000, 567213, 0.06],
        [26930000, 1537113, 0.0685],
        [161645000, 10765091, 0.0965],
      ],
    },
  },
  NJ: {
    name: 'New Jersey',
    type: 'bracket',
    sdiRate: 0.0023,
    allowanceCents: 100000,
    brackets: {
      single: [
        [0, 0, 0.014],
        [2000000, 28000, 0.0175],
        [3500000, 54250, 0.035],
        [4000000, 71750, 0.05525],
        [7500000, 265125, 0.0637],
        [50000000, 2972375, 0.0897],
        [100000000, 7457375, 0.1075],
      ],
      // NJ head-of-household filers use the same table as married filing jointly.
      married_joint: [
        [0, 0, 0.014],
        [2000000, 28000, 0.0175],
        [5000000, 80500, 0.0245],
        [7000000, 129500, 0.035],
        [8000000, 164500, 0.05525],
        [15000000, 551250, 0.0637],
        [50000000, 2780750, 0.0897],
        [100000000, 7265750, 0.1075],
      ],
      head_of_household: [
        [0, 0, 0.014],
        [2000000, 28000, 0.0175],
        [5000000, 80500, 0.0245],
        [7000000, 129500, 0.035],
        [8000000, 164500, 0.05525],
        [15000000, 551250, 0.0637],
        [50000000, 2780750, 0.0897],
        [100000000, 7265750, 0.1075],
      ],
    },
  },
};

/**
 * @returns {{ stateIncomeCents: number, sdiCents: number }}
 */
export function stateTaxes({
  taxableWageCents,
  stateCode = 'TX',
  filingStatus = 'single',
  allowances = 0,
  extraCents = 0,
  frequency = 'biweekly',
  exempt = false,
}) {
  const cfg = STATE_TAX[stateCode];
  if (!cfg) return { stateIncomeCents: 0, sdiCents: 0 };

  const periods = PERIODS_PER_YEAR[frequency] ?? 26;
  const sdiCents = cfg.sdiRate ? Math.round(taxableWageCents * cfg.sdiRate) : 0;

  if (exempt || cfg.type === 'none') return { stateIncomeCents: 0, sdiCents };

  const allowanceRelief = (cfg.allowanceCents ?? 0) * allowances;
  let annual = taxableWageCents * periods - allowanceRelief;
  if (annual < 0) annual = 0;

  let annualTax = 0;
  if (cfg.type === 'flat') {
    annualTax = annual * cfg.rate;
  } else if (cfg.type === 'bracket') {
    const table = cfg.brackets[filingStatus] ?? cfg.brackets.single;
    for (let i = table.length - 1; i >= 0; i--) {
      const [over, base, rate] = table[i];
      if (annual > over) {
        annualTax = base + (annual - over) * rate;
        break;
      }
    }
  }

  const stateIncomeCents = Math.max(0, Math.round(annualTax / periods) + extraCents);
  return { stateIncomeCents, sdiCents };
}

export function listStates() {
  return Object.entries(STATE_TAX)
    .map(([code, cfg]) => ({
      code,
      name: cfg.name,
      type: cfg.type,
      rate: cfg.rate ?? null,
      hasSdi: Boolean(cfg.sdiRate),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const TAX_TABLES = { FED_STANDARD, FED_MULTIPLE, W4_ADJUSTMENT, FICA, FUTA, STATE_TAX };
