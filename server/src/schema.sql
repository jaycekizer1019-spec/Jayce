-- Aurum Payroll — core schema
-- All money is stored in integer CENTS. Never floats.
-- All timestamps are ISO-8601 UTC strings.

PRAGMA foreign_keys = ON;

-- ─────────────────────────────────────────────────────────── org & users ──

CREATE TABLE IF NOT EXISTS company (
  id                  INTEGER PRIMARY KEY CHECK (id = 1),
  legal_name          TEXT NOT NULL,
  dba                 TEXT,
  ein                 TEXT,
  address_line1       TEXT,
  address_line2       TEXT,
  city                TEXT,
  state               TEXT,
  postal_code         TEXT,
  phone               TEXT,
  pay_frequency       TEXT NOT NULL DEFAULT 'biweekly'
                        CHECK (pay_frequency IN ('weekly','biweekly','semimonthly','monthly')),
  overtime_threshold  REAL NOT NULL DEFAULT 40,      -- hours/week before OT
  overtime_multiplier REAL NOT NULL DEFAULT 1.5,
  doubletime_threshold REAL,                          -- hours/week before 2x (CA-style), null = off
  doubletime_multiplier REAL NOT NULL DEFAULT 2.0,
  suta_rate           REAL NOT NULL DEFAULT 0.027,   -- employer state unemployment
  suta_wage_base      INTEGER NOT NULL DEFAULT 700000,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name     TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'admin'
                  CHECK (role IN ('owner','admin','manager','viewer')),
  avatar_seed   TEXT,
  last_login_at TEXT,
  created_at    TEXT NOT NULL
);

-- ──────────────────────────────────────────────────────────────── people ──

CREATE TABLE IF NOT EXISTS employees (
  id                TEXT PRIMARY KEY,
  employee_number   TEXT UNIQUE,
  first_name        TEXT NOT NULL,
  last_name         TEXT NOT NULL,
  preferred_name    TEXT,
  email             TEXT,
  phone             TEXT,
  avatar_seed       TEXT,

  -- employment
  status            TEXT NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active','onboarding','leave','terminated')),
  worker_type       TEXT NOT NULL DEFAULT 'w2'
                      CHECK (worker_type IN ('w2','1099')),
  job_title         TEXT,
  department        TEXT,
  location          TEXT,
  manager_id        TEXT REFERENCES employees(id) ON DELETE SET NULL,
  hired_on          TEXT,
  terminated_on     TEXT,

  -- compensation
  pay_type          TEXT NOT NULL DEFAULT 'hourly'
                      CHECK (pay_type IN ('hourly','salary')),
  pay_rate_cents    INTEGER NOT NULL DEFAULT 0,  -- hourly: per hour. salary: per YEAR.
  standard_hours    REAL NOT NULL DEFAULT 40,    -- per week, used for salary->period conversion
  exempt_from_ot    INTEGER NOT NULL DEFAULT 0,

  -- address
  address_line1     TEXT,
  address_line2     TEXT,
  city              TEXT,
  state             TEXT,
  postal_code       TEXT,

  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_employees_status ON employees(status);
CREATE INDEX IF NOT EXISTS idx_employees_dept   ON employees(department);

-- Tax profile — one row per employee (Form W-4, 2020+ redesign).
CREATE TABLE IF NOT EXISTS tax_profiles (
  employee_id            TEXT PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
  ssn_last4              TEXT,           -- only the last 4 are ever persisted
  filing_status          TEXT NOT NULL DEFAULT 'single'
                           CHECK (filing_status IN ('single','married_joint','head_of_household')),
  multiple_jobs          INTEGER NOT NULL DEFAULT 0,   -- W-4 Step 2(c) checkbox
  dependents_cents       INTEGER NOT NULL DEFAULT 0,   -- W-4 Step 3 total credit amount
  other_income_cents     INTEGER NOT NULL DEFAULT 0,   -- Step 4(a) annual
  deductions_cents       INTEGER NOT NULL DEFAULT 0,   -- Step 4(b) annual
  extra_withholding_cents INTEGER NOT NULL DEFAULT 0,  -- Step 4(c) per pay period
  state_code             TEXT NOT NULL DEFAULT 'TX',
  state_allowances       INTEGER NOT NULL DEFAULT 0,
  state_extra_cents      INTEGER NOT NULL DEFAULT 0,
  exempt_federal         INTEGER NOT NULL DEFAULT 0,
  exempt_state           INTEGER NOT NULL DEFAULT 0,
  w4_signed_on           TEXT,
  updated_at             TEXT NOT NULL
);

-- Recurring per-period deductions & contributions.
CREATE TABLE IF NOT EXISTS deductions (
  id            TEXT PRIMARY KEY,
  employee_id   TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  label         TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('pretax','posttax','employer_match')),
  calc          TEXT NOT NULL CHECK (calc IN ('fixed','percent_gross')),
  amount_cents  INTEGER NOT NULL DEFAULT 0,
  percent       REAL NOT NULL DEFAULT 0,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_deductions_emp ON deductions(employee_id);

-- ──────────────────────────────────────────────────────────── time & work ──

CREATE TABLE IF NOT EXISTS time_entries (
  id            TEXT PRIMARY KEY,
  employee_id   TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  work_date     TEXT NOT NULL,            -- YYYY-MM-DD
  clock_in      TEXT,                     -- ISO datetime
  clock_out     TEXT,                     -- ISO datetime, null while running
  break_minutes INTEGER NOT NULL DEFAULT 0,
  hours         REAL NOT NULL DEFAULT 0,  -- derived on close, authoritative for payroll
  category      TEXT NOT NULL DEFAULT 'regular'
                  CHECK (category IN ('regular','pto','sick','holiday','unpaid')),
  note          TEXT,
  approved      INTEGER NOT NULL DEFAULT 0,
  locked_run_id TEXT REFERENCES pay_runs(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_time_emp_date ON time_entries(employee_id, work_date);
CREATE INDEX IF NOT EXISTS idx_time_date     ON time_entries(work_date);

-- ───────────────────────────────────────────────────────────── scheduling ──

CREATE TABLE IF NOT EXISTS shifts (
  id            TEXT PRIMARY KEY,
  employee_id   TEXT REFERENCES employees(id) ON DELETE CASCADE,  -- null = open shift
  title         TEXT,
  starts_at     TEXT NOT NULL,            -- ISO datetime
  ends_at       TEXT NOT NULL,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  location      TEXT,
  color         TEXT,
  note          TEXT,
  status        TEXT NOT NULL DEFAULT 'scheduled'
                  CHECK (status IN ('draft','scheduled','published','completed','cancelled')),
  series_id     TEXT,                     -- groups instances of a recurring rule
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shifts_range ON shifts(starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_shifts_emp   ON shifts(employee_id);

CREATE TABLE IF NOT EXISTS time_off_requests (
  id           TEXT PRIMARY KEY,
  employee_id  TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL DEFAULT 'pto' CHECK (kind IN ('pto','sick','unpaid','bereavement')),
  start_date   TEXT NOT NULL,
  end_date     TEXT NOT NULL,
  hours_per_day REAL NOT NULL DEFAULT 8,
  reason       TEXT,
  status       TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','approved','denied','cancelled')),
  decided_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at   TEXT,
  created_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pto_emp ON time_off_requests(employee_id);

-- ──────────────────────────────────────────────────────────────── banking ──

-- Employer funding account (money comes OUT of here).
CREATE TABLE IF NOT EXISTS funding_accounts (
  id                TEXT PRIMARY KEY,
  provider          TEXT NOT NULL DEFAULT 'sandbox',
  institution_name  TEXT NOT NULL,
  nickname          TEXT,
  account_last4     TEXT NOT NULL,
  routing_last4     TEXT NOT NULL,
  account_type      TEXT NOT NULL DEFAULT 'checking'
                      CHECK (account_type IN ('checking','savings')),
  external_token    TEXT,                 -- opaque token from the bank provider
  status            TEXT NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending','verifying','verified','failed','disconnected')),
  balance_cents     INTEGER NOT NULL DEFAULT 0,
  is_primary        INTEGER NOT NULL DEFAULT 0,
  connected_at      TEXT,
  created_at        TEXT NOT NULL
);

-- Employee direct-deposit destinations (money goes IN to here). Supports splits.
CREATE TABLE IF NOT EXISTS bank_accounts (
  id              TEXT PRIMARY KEY,
  employee_id     TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  institution_name TEXT NOT NULL,
  account_last4   TEXT NOT NULL,
  routing_last4   TEXT NOT NULL,
  account_type    TEXT NOT NULL DEFAULT 'checking'
                    CHECK (account_type IN ('checking','savings')),
  external_token  TEXT,
  split_type      TEXT NOT NULL DEFAULT 'remainder'
                    CHECK (split_type IN ('remainder','percent','fixed')),
  split_value     REAL NOT NULL DEFAULT 100,
  status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','verifying','verified','failed','disconnected')),
  created_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bank_emp ON bank_accounts(employee_id);

-- ──────────────────────────────────────────────────────────────── payroll ──

CREATE TABLE IF NOT EXISTS pay_runs (
  id                  TEXT PRIMARY KEY,
  label               TEXT NOT NULL,
  period_start        TEXT NOT NULL,
  period_end          TEXT NOT NULL,
  pay_date            TEXT NOT NULL,
  pay_frequency       TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft','calculated','approved','funding','paid','failed','cancelled')),
  funding_account_id  TEXT REFERENCES funding_accounts(id) ON DELETE SET NULL,

  total_gross_cents   INTEGER NOT NULL DEFAULT 0,
  total_net_cents     INTEGER NOT NULL DEFAULT 0,
  total_ee_tax_cents  INTEGER NOT NULL DEFAULT 0,
  total_er_tax_cents  INTEGER NOT NULL DEFAULT 0,
  total_deduction_cents INTEGER NOT NULL DEFAULT 0,
  total_cost_cents    INTEGER NOT NULL DEFAULT 0,

  approved_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at         TEXT,
  submitted_at        TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_runs_status ON pay_runs(status);

CREATE TABLE IF NOT EXISTS paychecks (
  id                  TEXT PRIMARY KEY,
  pay_run_id          TEXT NOT NULL REFERENCES pay_runs(id) ON DELETE CASCADE,
  employee_id         TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  check_number        TEXT,

  regular_hours       REAL NOT NULL DEFAULT 0,
  overtime_hours      REAL NOT NULL DEFAULT 0,
  doubletime_hours    REAL NOT NULL DEFAULT 0,
  pto_hours           REAL NOT NULL DEFAULT 0,
  holiday_hours       REAL NOT NULL DEFAULT 0,

  regular_cents       INTEGER NOT NULL DEFAULT 0,
  overtime_cents      INTEGER NOT NULL DEFAULT 0,
  doubletime_cents    INTEGER NOT NULL DEFAULT 0,
  pto_cents           INTEGER NOT NULL DEFAULT 0,
  holiday_cents       INTEGER NOT NULL DEFAULT 0,
  bonus_cents         INTEGER NOT NULL DEFAULT 0,
  reimbursement_cents INTEGER NOT NULL DEFAULT 0,

  gross_cents         INTEGER NOT NULL DEFAULT 0,
  pretax_cents        INTEGER NOT NULL DEFAULT 0,
  taxable_cents       INTEGER NOT NULL DEFAULT 0,

  fed_income_cents    INTEGER NOT NULL DEFAULT 0,
  social_security_cents INTEGER NOT NULL DEFAULT 0,
  medicare_cents      INTEGER NOT NULL DEFAULT 0,
  addl_medicare_cents INTEGER NOT NULL DEFAULT 0,
  state_income_cents  INTEGER NOT NULL DEFAULT 0,
  sdi_cents           INTEGER NOT NULL DEFAULT 0,

  er_social_security_cents INTEGER NOT NULL DEFAULT 0,
  er_medicare_cents   INTEGER NOT NULL DEFAULT 0,
  er_futa_cents       INTEGER NOT NULL DEFAULT 0,
  er_suta_cents       INTEGER NOT NULL DEFAULT 0,
  er_benefits_cents   INTEGER NOT NULL DEFAULT 0,

  posttax_cents       INTEGER NOT NULL DEFAULT 0,
  net_cents           INTEGER NOT NULL DEFAULT 0,
  employer_cost_cents INTEGER NOT NULL DEFAULT 0,

  payment_method      TEXT NOT NULL DEFAULT 'direct_deposit'
                        CHECK (payment_method IN ('direct_deposit','check','manual')),
  detail_json         TEXT,               -- line-item breakdown snapshot
  created_at          TEXT NOT NULL,
  UNIQUE (pay_run_id, employee_id)
);

CREATE INDEX IF NOT EXISTS idx_paychecks_emp ON paychecks(employee_id);

-- One ACH/check disbursement per paycheck destination.
CREATE TABLE IF NOT EXISTS payments (
  id                 TEXT PRIMARY KEY,
  paycheck_id        TEXT NOT NULL REFERENCES paychecks(id) ON DELETE CASCADE,
  pay_run_id         TEXT NOT NULL REFERENCES pay_runs(id) ON DELETE CASCADE,
  employee_id        TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  bank_account_id    TEXT REFERENCES bank_accounts(id) ON DELETE SET NULL,
  funding_account_id TEXT REFERENCES funding_accounts(id) ON DELETE SET NULL,
  method             TEXT NOT NULL DEFAULT 'ach'
                       CHECK (method IN ('ach','check','manual')),
  amount_cents       INTEGER NOT NULL,
  status             TEXT NOT NULL DEFAULT 'queued'
                       CHECK (status IN ('queued','submitted','in_transit','settled','returned','failed','cancelled')),
  trace_number       TEXT,
  provider_ref       TEXT,
  failure_reason     TEXT,
  effective_date     TEXT,
  submitted_at       TEXT,
  settled_at         TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payments_run ON payments(pay_run_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);

-- ────────────────────────────────────────────────────────────────── audit ──

CREATE TABLE IF NOT EXISTS audit_log (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT,
  actor_email TEXT,
  action      TEXT NOT NULL,
  entity      TEXT NOT NULL,
  entity_id   TEXT,
  summary     TEXT,
  meta_json   TEXT,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
