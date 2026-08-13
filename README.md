# Aurum Payroll

A full-stack payroll CRM: employee records with tax withholding, time tracking,
shift scheduling on a calendar, paycheck calculation, and ACH direct deposit.

```
npm install
npm run seed     # demo company: 15 employees, 10 weeks of history, 4 paid runs
npm run dev      # API on :4000, web on :5173
```

Sign in with `admin@aurumpayroll.test` / `aurum1234`.

For a single-port build: `npm run build && npm start` → http://localhost:4000

**Also in this repo:** [`site/`](site/README.md) — Jace Site Commerce, a
dependency-free 4K marketing site with a live estimator and payroll agent.
Open `site/index.html`.

---

## Read this before you pay anyone real money

**Payments are simulated by default.** `BANK_PROVIDER=sandbox` runs the whole ACH
lifecycle — submitted, in transit, settled — without touching a bank. The UI shows a
sandbox badge everywhere so a simulated settlement is never mistaken for a real one.

**Aurum calculates taxes; it does not file or remit them.** You are still responsible
for EFTPS deposits, Forms 941/940, state filings, and W-2 distribution. The Reports tab
tells you what you owe and to whom.

**The tax tables need refreshing every January.** They are constants in
`server/src/services/taxEngine.js`, versioned in one place and covered by tests.

**Originating ACH is regulated.** Going live requires an agreement with a licensed
originator or BaaS partner, underwriting approval, and signed NACHA authorization from
every employee you credit. See the header comment in `server/src/services/bank/achProvider.js`.

---

## What it does

**Employees** — full records, W-4 tax profiles (2020+ revision), recurring pre-tax /
post-tax / employer-match deductions, direct-deposit accounts, and year-to-date totals.
Only the last four digits of an SSN are ever stored.

**Time tracking** — clock in/out or manual entry with date and time, break deduction,
paid-leave categories, and bulk approval. Overtime is computed **per FLSA workweek**,
not per pay period, so 45h one week and 35h the next still produces 5 hours of overtime.

**Schedule** — month and week calendar views, recurring shift series, open (unassigned)
shifts, time-off requests, and pay dates rendered inline. Completed shifts convert into
timesheet entries in one action, and approving paid time off writes the leave hours
directly into timesheets so they land in the next run.

**Payroll** — preview a period before committing, then calculate gross → pre-tax
deductions → federal/FICA/state withholding → post-tax deductions → net. Approving a run
locks the timesheets it consumed. Every paycheck produces an itemized pay stub with a
YTD summary, printable to PDF.

**Banking** — connect a funding account (bank-login widget or manual routing/account
entry with ABA checksum validation), run a pre-flight check, then submit one ACH credit
per employee. Payments are tracked through settlement, with NACHA return codes surfaced
on failures. Employees without a verified account are flagged for paper checks; the run
still completes.

**Reports** — quarterly tax liability by agency and form, per-employee YTD (CSV export
for W-2 prep), labor cost by department over any date range, and a full audit log.

---

## The tax engine

`server/src/services/taxEngine.js` implements the IRS Publication 15-T **percentage
method** for automated payroll systems, Worksheet 1A.

- **Federal income tax** — annualized wages against filing-status rate schedules, with
  the Step 2 multiple-jobs tables, Step 3 dependent credits, and Step 4 adjustments.
- **Social Security** — 6.2% capped at the annual wage base, YTD-aware so it stops
  mid-period at the cap.
- **Medicare** — 1.45% uncapped, plus the 0.9% Additional Medicare surtax above $200k YTD.
- **FUTA / SUTA** — employer-side, each respecting its own wage base.
- **State income tax** — three shapes: `none`, `flat` (optionally with per-allowance
  exemptions), and `bracket` (progressive schedules by filing status). SDI is modeled
  where it applies. 25 states configured; local and municipal taxes are not modeled.

All money is integer **cents** end to end. No floats touch a dollar amount.

### Correctness guards

Bracket tables are the easiest thing in a payroll system to get quietly wrong — a
cumulative base entered an order of magnitude too high over-withholds for everyone in
that state without throwing anything. `server/tests/payroll.test.js` asserts:

- no state withholds more than 25% of wages at any realistic income,
- every bracket table is monotonic,
- each row's stated base reconciles against the marginal rate below it,
- known figures for NY/CA/NJ land in the right neighborhood.

```
npm test      # 44 tests
```

---

## Architecture

```
server/
  src/
    schema.sql              integer-cents schema, ISO-8601 timestamps
    db.js  auth.js          SQLite (WAL), bcrypt + JWT, role gates
    services/
      taxEngine.js          withholding tables and calculations
      payrollEngine.js      hour bucketing → itemized paycheck (pure functions)
      bank/
        index.js            provider interface
        sandboxProvider.js  simulated ACH lifecycle
        achProvider.js      real-processor adapter (the one seam to fill in)
    routes/                 auth, employees, timesheets, schedule, payroll,
                            banking, reports, company
  tests/payroll.test.js
web/
  src/
    components/             UI primitives, SVG charts, generated artwork
    pages/                  dashboard, employees, time, schedule, payroll,
                            pay run, pay stub, banking, reports, settings
    styles/                 token-based design system
```

The payroll engine takes plain data and returns plain data — no database access — which
is why the math is testable in isolation.

### Roles

`owner` > `admin` > `manager` > `viewer`. Approving a run and moving money require admin
or owner. The server enforces this independently of what the interface offers.

---

## Going live with real payments

Everything already speaks one interface, so this is the only file that changes:

1. Get an account with a licensed originator (Increase, Modern Treasury, Column,
   Stripe Treasury, Dwolla + Plaid) and complete their underwriting.
2. Fill in the `fetch` calls in `server/src/services/bank/achProvider.js`.
3. Set `BANK_PROVIDER=ach` plus `ACH_API_BASE`, `ACH_API_KEY`, `ACH_ORIGINATOR_ID`.
4. Set a real `JWT_SECRET` and run behind TLS.

The UI switches its sandbox badge to a live-money warning automatically, and the
disburse dialog changes its confirmation copy to match.

## Configuration

See `.env.example`. Copy it to `.env` and adjust.
