import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { ah, audit, displayName, httpError, id, now, parse } from '../lib/util.js';
import { getProvider, isLiveMoney, providerName, RETURN_CODES } from '../services/bank/index.js';
import { nextBusinessDay } from '../services/bank/sandboxProvider.js';

export const bankingRouter = Router();
bankingRouter.use(requireAuth);

bankingRouter.get('/provider', (_req, res) => {
  res.json({
    provider: providerName(),
    live: isLiveMoney(),
    // The UI shows a loud banner whenever this is false so nobody mistakes a
    // simulated settlement for a real one.
    notice: isLiveMoney()
      ? 'Transfers submitted here move real money.'
      : 'Payments are simulated end to end and no real money moves.',
  });
});

// ── link flow ──────────────────────────────────────────────────────────────

bankingRouter.post('/link/session', requireRole('admin'), ah(async (req, res) => {
  const provider = getProvider();
  const session = await provider.createLinkSession({ userId: req.user.id });
  res.json(session);
}));

/**
 * Exchange the public token for an access token and persist the chosen account.
 * `target: 'funding'` stores the employer account money leaves from;
 * `target: 'employee'` stores an employee's direct-deposit destination.
 */
bankingRouter.post('/link/exchange', requireRole('admin'), ah(async (req, res) => {
  const body = parse(z.object({
    publicToken: z.string().min(1),
    institutionId: z.string().optional(),
    accountIndex: z.number().int().min(0).default(0),
    target: z.enum(['funding', 'employee']),
    employeeId: z.string().optional(),
    nickname: z.string().optional(),
    splitType: z.enum(['remainder', 'percent', 'fixed']).default('remainder'),
    splitValue: z.number().min(0).default(100),
  }), req.body);

  if (body.target === 'employee' && !body.employeeId) {
    throw httpError(400, 'employeeId is required when linking an employee account.');
  }

  const provider = getProvider();
  const result = await provider.exchangeLinkToken(body.publicToken, {
    institutionId: body.institutionId,
  });

  const account = result.accounts?.[body.accountIndex] ?? result.accounts?.[0];
  if (!account) throw httpError(502, 'The bank returned no accounts for this login.');

  const institutionName = result.institution?.name ?? account.institution ?? 'Bank';
  const ts = now();

  if (body.target === 'funding') {
    const isFirst = db.prepare('SELECT COUNT(*) AS n FROM funding_accounts').get().n === 0;
    const record = {
      id: id(),
      provider: providerName(),
      institution_name: institutionName,
      nickname: body.nickname || `${institutionName} ${account.type ?? 'checking'}`,
      account_last4: account.accountLast4 ?? '0000',
      routing_last4: account.routingLast4 ?? '0000',
      account_type: account.type === 'savings' ? 'savings' : 'checking',
      external_token: result.accessToken,
      status: 'verified',
      balance_cents: account.availableCents ?? 0,
      is_primary: isFirst ? 1 : 0,
      connected_at: ts,
      created_at: ts,
    };
    db.prepare(`
      INSERT INTO funding_accounts (id, provider, institution_name, nickname, account_last4,
        routing_last4, account_type, external_token, status, balance_cents, is_primary, connected_at, created_at)
      VALUES (@id, @provider, @institution_name, @nickname, @account_last4, @routing_last4,
        @account_type, @external_token, @status, @balance_cents, @is_primary, @connected_at, @created_at)`)
      .run(record);

    audit(req, {
      action: 'bank.link_funding', entity: 'funding_account', entityId: record.id,
      summary: `Linked funding account ${institutionName} ••${record.account_last4}`,
    });
    return res.status(201).json({ fundingAccount: redactFunding(record) });
  }

  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(body.employeeId);
  if (!employee) throw httpError(404, 'Employee not found.');

  const record = {
    id: id(),
    employee_id: body.employeeId,
    institution_name: institutionName,
    account_last4: account.accountLast4 ?? '0000',
    routing_last4: account.routingLast4 ?? '0000',
    account_type: account.type === 'savings' ? 'savings' : 'checking',
    external_token: result.accessToken,
    split_type: body.splitType,
    split_value: body.splitValue,
    status: 'verified',
    created_at: ts,
  };
  db.prepare(`
    INSERT INTO bank_accounts (id, employee_id, institution_name, account_last4, routing_last4,
      account_type, external_token, split_type, split_value, status, created_at)
    VALUES (@id, @employee_id, @institution_name, @account_last4, @routing_last4,
      @account_type, @external_token, @split_type, @split_value, @status, @created_at)`)
    .run(record);

  audit(req, {
    action: 'bank.link_employee', entity: 'bank_account', entityId: record.id,
    summary: `Linked direct deposit for ${displayName(employee)}`,
  });
  res.status(201).json({ bankAccount: redactBank(record) });
}));

/**
 * Manual entry path for shops that key in routing/account numbers instead of
 * using the bank-login widget. We store only the last four of each.
 */
bankingRouter.post('/accounts/manual', requireRole('admin'), ah(async (req, res) => {
  const body = parse(z.object({
    target: z.enum(['funding', 'employee']),
    employeeId: z.string().optional(),
    institutionName: z.string().min(1),
    nickname: z.string().optional(),
    routingNumber: z.string().regex(/^\d{9}$/, 'Routing number must be exactly 9 digits.'),
    accountNumber: z.string().regex(/^\d{4,17}$/, 'Account number must be 4–17 digits.'),
    accountType: z.enum(['checking', 'savings']).default('checking'),
    splitType: z.enum(['remainder', 'percent', 'fixed']).default('remainder'),
    splitValue: z.number().min(0).default(100),
  }), req.body);

  if (!isValidRouting(body.routingNumber)) {
    throw httpError(400, 'That routing number fails the ABA checksum.');
  }

  const ts = now();
  const accountLast4 = body.accountNumber.slice(-4);
  const routingLast4 = body.routingNumber.slice(-4);

  // Manual accounts start unverified — micro-deposits confirm them.
  if (body.target === 'funding') {
    const isFirst = db.prepare('SELECT COUNT(*) AS n FROM funding_accounts').get().n === 0;
    const record = {
      id: id(), provider: providerName(), institution_name: body.institutionName,
      nickname: body.nickname || `${body.institutionName} ${body.accountType}`,
      account_last4: accountLast4, routing_last4: routingLast4,
      account_type: body.accountType, external_token: null,
      status: 'verifying', balance_cents: 0, is_primary: isFirst ? 1 : 0,
      connected_at: null, created_at: ts,
    };
    db.prepare(`
      INSERT INTO funding_accounts (id, provider, institution_name, nickname, account_last4,
        routing_last4, account_type, external_token, status, balance_cents, is_primary, connected_at, created_at)
      VALUES (@id, @provider, @institution_name, @nickname, @account_last4, @routing_last4,
        @account_type, @external_token, @status, @balance_cents, @is_primary, @connected_at, @created_at)`)
      .run(record);
    audit(req, { action: 'bank.manual_funding', entity: 'funding_account', entityId: record.id, summary: `Added funding account ••${accountLast4}` });
    return res.status(201).json({ fundingAccount: redactFunding(record) });
  }

  if (!body.employeeId) throw httpError(400, 'employeeId is required.');
  const record = {
    id: id(), employee_id: body.employeeId, institution_name: body.institutionName,
    account_last4: accountLast4, routing_last4: routingLast4,
    account_type: body.accountType, external_token: null,
    split_type: body.splitType, split_value: body.splitValue,
    status: 'verifying', created_at: ts,
  };
  db.prepare(`
    INSERT INTO bank_accounts (id, employee_id, institution_name, account_last4, routing_last4,
      account_type, external_token, split_type, split_value, status, created_at)
    VALUES (@id, @employee_id, @institution_name, @account_last4, @routing_last4,
      @account_type, @external_token, @split_type, @split_value, @status, @created_at)`)
    .run(record);
  audit(req, { action: 'bank.manual_employee', entity: 'bank_account', entityId: record.id, summary: `Added deposit account ••${accountLast4}` });
  res.status(201).json({ bankAccount: redactBank(record) });
}));

bankingRouter.post('/accounts/:id/verify', requireRole('admin'), ah(async (req, res) => {
  const bank = db.prepare('SELECT * FROM bank_accounts WHERE id = ?').get(req.params.id);
  const funding = bank ? null : db.prepare('SELECT * FROM funding_accounts WHERE id = ?').get(req.params.id);
  if (!bank && !funding) throw httpError(404, 'Account not found.');

  const provider = getProvider();
  const { status } = await provider.verifyAccount((bank ?? funding).external_token);

  if (bank) db.prepare('UPDATE bank_accounts SET status = ? WHERE id = ?').run(status, bank.id);
  else db.prepare('UPDATE funding_accounts SET status = ?, connected_at = ? WHERE id = ?').run(status, now(), funding.id);

  res.json({ status });
}));

// ── funding accounts ───────────────────────────────────────────────────────

bankingRouter.get('/funding', ah(async (_req, res) => {
  const accounts = db.prepare('SELECT * FROM funding_accounts ORDER BY is_primary DESC, created_at').all();
  res.json({ accounts: accounts.map(redactFunding) });
}));

bankingRouter.post('/funding/:id/primary', requireRole('admin'), ah(async (req, res) => {
  const account = db.prepare('SELECT * FROM funding_accounts WHERE id = ?').get(req.params.id);
  if (!account) throw httpError(404, 'Funding account not found.');
  const run = db.transaction(() => {
    db.prepare('UPDATE funding_accounts SET is_primary = 0').run();
    db.prepare('UPDATE funding_accounts SET is_primary = 1 WHERE id = ?').run(req.params.id);
  });
  run();
  res.json({ ok: true });
}));

bankingRouter.post('/funding/:id/refresh', requireRole('admin'), ah(async (req, res) => {
  const account = db.prepare('SELECT * FROM funding_accounts WHERE id = ?').get(req.params.id);
  if (!account) throw httpError(404, 'Funding account not found.');
  if (!account.external_token) throw httpError(400, 'This account has no live connection to refresh.');

  const { availableCents } = await getProvider().getBalance(account.external_token);
  db.prepare('UPDATE funding_accounts SET balance_cents = ? WHERE id = ?').run(availableCents, account.id);
  res.json({ balanceCents: availableCents });
}));

bankingRouter.delete('/funding/:id', requireRole('admin'), ah(async (req, res) => {
  const inFlight = db.prepare(`
    SELECT COUNT(*) AS n FROM payments
    WHERE funding_account_id = ? AND status IN ('queued','submitted','in_transit')`).get(req.params.id).n;
  if (inFlight > 0) throw httpError(409, `${inFlight} payment(s) are still in flight from this account.`);

  db.prepare("UPDATE funding_accounts SET status = 'disconnected' WHERE id = ?").run(req.params.id);
  audit(req, { action: 'bank.disconnect', entity: 'funding_account', entityId: req.params.id, summary: 'Disconnected funding account' });
  res.json({ disconnected: true });
}));

bankingRouter.delete('/accounts/:id', requireRole('admin'), ah(async (req, res) => {
  db.prepare('DELETE FROM bank_accounts WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
}));

// ── disbursement ───────────────────────────────────────────────────────────

/**
 * Pre-flight check before money moves: who is missing a bank account, is the
 * funding balance sufficient, is the run in the right state.
 */
bankingRouter.get('/runs/:id/preflight', ah(async (req, res) => {
  const run = db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(req.params.id);
  if (!run) throw httpError(404, 'Pay run not found.');

  const checks = db.prepare(`
    SELECT p.*, e.first_name, e.last_name, e.preferred_name,
      (SELECT COUNT(*) FROM bank_accounts ba WHERE ba.employee_id = e.id AND ba.status = 'verified') AS bank_count
    FROM paychecks p JOIN employees e ON e.id = p.employee_id
    WHERE p.pay_run_id = ?`).all(run.id);

  const missingBank = checks.filter((c) => c.bank_count === 0).map((c) => ({
    employeeId: c.employee_id, name: displayName(c), netCents: c.net_cents,
  }));

  const funding = db.prepare("SELECT * FROM funding_accounts WHERE status = 'verified' ORDER BY is_primary DESC LIMIT 1").get();
  const totalNet = checks.reduce((sum, c) => sum + c.net_cents, 0);
  const taxLiability = checks.reduce(
    (sum, c) => sum + c.fed_income_cents + c.social_security_cents * 2 + c.medicare_cents * 2 +
      c.addl_medicare_cents + c.state_income_cents + c.sdi_cents + c.er_futa_cents + c.er_suta_cents, 0
  );

  const blockers = [];
  if (run.status !== 'approved') blockers.push(`Run must be approved before funding (currently ${run.status}).`);
  if (!funding) blockers.push('No verified funding account is connected.');
  if (funding && funding.balance_cents < totalNet) {
    blockers.push(`Funding balance is short by ${((totalNet - funding.balance_cents) / 100).toFixed(2)}.`);
  }
  if (checks.length === 0) blockers.push('This run has no paychecks.');

  res.json({
    ready: blockers.length === 0,
    blockers,
    warnings: missingBank.length
      ? [`${missingBank.length} employee(s) have no verified bank account and will be issued paper checks.`]
      : [],
    missingBank,
    funding: funding ? redactFunding(funding) : null,
    totalNetCents: totalNet,
    estimatedTaxLiabilityCents: taxLiability,
    directDepositCount: checks.length - missingBank.length,
    checkCount: missingBank.length,
    effectiveDate: nextBusinessDay(new Date(run.pay_date)),
    live: isLiveMoney(),
  });
}));

/** Submit the ACH batch. This is the money-moving action. */
bankingRouter.post('/runs/:id/disburse', requireRole('admin'), ah(async (req, res) => {
  const body = parse(z.object({
    fundingAccountId: z.string().optional(),
    effectiveDate: z.string().optional(),
    confirm: z.literal(true, { errorMap: () => ({ message: 'confirm must be true to submit payments.' }) }),
  }), req.body);

  const run = db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(req.params.id);
  if (!run) throw httpError(404, 'Pay run not found.');
  if (run.status !== 'approved') throw httpError(409, `Only an approved run can be disbursed (currently ${run.status}).`);

  const existing = db.prepare('SELECT COUNT(*) AS n FROM payments WHERE pay_run_id = ?').get(run.id).n;
  if (existing > 0) throw httpError(409, 'Payments have already been submitted for this run.');

  const funding = body.fundingAccountId
    ? db.prepare('SELECT * FROM funding_accounts WHERE id = ?').get(body.fundingAccountId)
    : db.prepare("SELECT * FROM funding_accounts WHERE status = 'verified' ORDER BY is_primary DESC LIMIT 1").get();
  if (!funding) throw httpError(400, 'No verified funding account is available.');
  if (funding.status !== 'verified') throw httpError(400, 'The selected funding account is not verified.');

  const paychecks = db.prepare(`
    SELECT p.*, e.first_name, e.last_name, e.preferred_name
    FROM paychecks p JOIN employees e ON e.id = p.employee_id
    WHERE p.pay_run_id = ? AND p.net_cents > 0`).all(run.id);
  if (paychecks.length === 0) throw httpError(400, 'Nothing to pay in this run.');

  const totalNet = paychecks.reduce((s, p) => s + p.net_cents, 0);
  if (funding.balance_cents < totalNet) {
    throw httpError(400, `Funding account is short: needs ${(totalNet / 100).toFixed(2)}, has ${(funding.balance_cents / 100).toFixed(2)}.`);
  }

  const effectiveDate = body.effectiveDate || nextBusinessDay(new Date(run.pay_date));
  const ts = now();

  // Build one payment row per paycheck, routed to the employee's primary
  // verified account or flagged as a paper check when there isn't one.
  const bankStmt = db.prepare(
    "SELECT * FROM bank_accounts WHERE employee_id = ? AND status = 'verified' ORDER BY split_type = 'remainder' DESC, created_at LIMIT 1"
  );

  const achItems = [];
  const paymentRows = [];

  for (const p of paychecks) {
    const bank = bankStmt.get(p.employee_id);
    const paymentId = id();
    const row = {
      id: paymentId,
      paycheck_id: p.id,
      pay_run_id: run.id,
      employee_id: p.employee_id,
      bank_account_id: bank?.id ?? null,
      funding_account_id: funding.id,
      method: bank ? 'ach' : 'check',
      amount_cents: p.net_cents,
      status: bank ? 'queued' : 'settled', // paper checks are handed over, not tracked
      trace_number: null,
      provider_ref: null,
      failure_reason: null,
      effective_date: effectiveDate,
      submitted_at: null,
      settled_at: bank ? null : ts,
      created_at: ts,
      updated_at: ts,
    };
    paymentRows.push(row);
    if (bank) {
      achItems.push({
        id: paymentId,
        amountCents: p.net_cents,
        destinationToken: bank.external_token,
        employeeName: displayName(p),
      });
    }
  }

  const insertPayment = db.prepare(`
    INSERT INTO payments (id, paycheck_id, pay_run_id, employee_id, bank_account_id, funding_account_id,
      method, amount_cents, status, trace_number, provider_ref, failure_reason, effective_date,
      submitted_at, settled_at, created_at, updated_at)
    VALUES (@id, @paycheck_id, @pay_run_id, @employee_id, @bank_account_id, @funding_account_id,
      @method, @amount_cents, @status, @trace_number, @provider_ref, @failure_reason, @effective_date,
      @submitted_at, @settled_at, @created_at, @updated_at)`);

  db.transaction(() => {
    for (const row of paymentRows) insertPayment.run(row);
    db.prepare("UPDATE pay_runs SET status = 'funding', funding_account_id = ?, submitted_at = ?, updated_at = ? WHERE id = ?")
      .run(funding.id, ts, ts, run.id);
  })();

  // Submit to the provider outside the transaction — network calls don't
  // belong inside a SQLite write lock.
  let batch;
  try {
    batch = await getProvider().submitBatch({
      funding,
      items: achItems,
      effectiveDate,
      idempotencyKey: `run-${run.id}`,
    });
  } catch (err) {
    db.transaction(() => {
      db.prepare("UPDATE payments SET status = 'failed', failure_reason = ?, updated_at = ? WHERE pay_run_id = ? AND method = 'ach'")
        .run(String(err.message).slice(0, 300), now(), run.id);
      db.prepare("UPDATE pay_runs SET status = 'failed', updated_at = ? WHERE id = ?").run(now(), run.id);
    })();
    audit(req, { action: 'payrun.disburse_failed', entity: 'pay_run', entityId: run.id, summary: err.message });
    throw httpError(502, `The bank rejected this batch: ${err.message}`);
  }

  const updateEntry = db.prepare(`
    UPDATE payments SET status = ?, trace_number = ?, provider_ref = ?, submitted_at = ?, updated_at = ?
    WHERE id = ?`);

  db.transaction(() => {
    for (const entry of batch.entries) {
      updateEntry.run(entry.status, entry.traceNumber, entry.providerRef, entry.submittedAt ?? ts, now(), entry.itemId);
    }
    // Debit the funding account for the whole batch.
    db.prepare('UPDATE funding_accounts SET balance_cents = balance_cents - ? WHERE id = ?')
      .run(totalNet, funding.id);
  })();

  audit(req, {
    action: 'payrun.disburse', entity: 'pay_run', entityId: run.id,
    summary: `Submitted ${achItems.length} ACH credits totaling ${(totalNet / 100).toFixed(2)}${isLiveMoney() ? '' : ' (sandbox)'}`,
    meta: { batchId: batch.batchId, effectiveDate, live: isLiveMoney() },
  });

  res.json({
    batchId: batch.batchId,
    submitted: achItems.length,
    checks: paymentRows.length - achItems.length,
    totalCents: totalNet,
    effectiveDate,
    live: isLiveMoney(),
    run: db.prepare('SELECT * FROM pay_runs WHERE id = ?').get(run.id),
  });
}));

/**
 * Advance in-flight payments. In sandbox this drives the simulated clock; with
 * a real processor it polls the provider for settlement/return status.
 */
bankingRouter.post('/payments/sync', ah(async (req, res) => {
  const pending = db.prepare(`
    SELECT * FROM payments WHERE status IN ('queued','submitted','in_transit')`).all();

  const provider = getProvider();
  const update = db.prepare(`
    UPDATE payments SET status = ?, settled_at = ?, failure_reason = ?, updated_at = ? WHERE id = ?`);

  let changed = 0;
  for (const payment of pending) {
    if (!payment.provider_ref) continue;
    const result = await provider.pollEntry(payment.provider_ref, {
      submittedAt: payment.submitted_at,
      willReturn: false,
    });
    if (result.status === payment.status) continue;
    update.run(
      result.status,
      result.settledAt ?? null,
      result.failureReason ? (RETURN_CODES[result.failureReason] ?? result.failureReason) : null,
      now(),
      payment.id
    );
    changed += 1;
  }

  // A run is paid once nothing is still moving.
  const runs = db.prepare("SELECT id FROM pay_runs WHERE status = 'funding'").all();
  for (const { id: runId } of runs) {
    const open = db.prepare(`
      SELECT COUNT(*) AS n FROM payments
      WHERE pay_run_id = ? AND status IN ('queued','submitted','in_transit')`).get(runId).n;
    if (open === 0) {
      const failed = db.prepare(
        "SELECT COUNT(*) AS n FROM payments WHERE pay_run_id = ? AND status IN ('returned','failed')"
      ).get(runId).n;
      db.prepare('UPDATE pay_runs SET status = ?, updated_at = ? WHERE id = ?')
        .run(failed > 0 ? 'failed' : 'paid', now(), runId);
    }
  }

  res.json({ checked: pending.length, changed });
}));

bankingRouter.get('/payments', ah(async (req, res) => {
  const { status, runId, limit = '100' } = req.query;
  const where = [];
  const params = { limit: Math.min(Number(limit) || 100, 500) };
  if (status && status !== 'all') { where.push('pm.status = @status'); params.status = status; }
  if (runId) { where.push('pm.pay_run_id = @runId'); params.runId = runId; }

  const payments = db.prepare(`
    SELECT pm.*, e.first_name, e.last_name, e.preferred_name, e.avatar_seed,
           ba.institution_name, ba.account_last4, r.label AS run_label, r.pay_date
    FROM payments pm
    JOIN employees e ON e.id = pm.employee_id
    LEFT JOIN bank_accounts ba ON ba.id = pm.bank_account_id
    LEFT JOIN pay_runs r ON r.id = pm.pay_run_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY pm.created_at DESC LIMIT @limit`).all(params);

  res.json({ payments: payments.map((p) => ({ ...p, display_name: displayName(p) })) });
}));

// ── helpers ────────────────────────────────────────────────────────────────

/** ABA routing checksum — catches typos before they become ACH returns. */
export function isValidRouting(routing) {
  if (!/^\d{9}$/.test(routing)) return false;
  const d = routing.split('').map(Number);
  const sum =
    3 * (d[0] + d[3] + d[6]) +
    7 * (d[1] + d[4] + d[7]) +
    1 * (d[2] + d[5] + d[8]);
  return sum % 10 === 0;
}

/** Never send provider access tokens to the browser. */
function redactFunding(a) {
  const { external_token, ...rest } = a;
  return { ...rest, connected: Boolean(external_token) };
}

function redactBank(a) {
  const { external_token, ...rest } = a;
  return { ...rest, connected: Boolean(external_token) };
}
