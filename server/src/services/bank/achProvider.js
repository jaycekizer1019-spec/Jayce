/**
 * Real ACH provider adapter — INTENTIONALLY NOT WIRED TO A LIVE PROCESSOR.
 *
 * This file is the single seam where Aurum connects to a real bank. Everything
 * else in the codebase already speaks this interface, so going live means
 * filling in the fetch calls below and setting BANK_PROVIDER=ach.
 *
 * ── Before you can move real money ────────────────────────────────────────
 * Originating ACH credits to employees is regulated. You need, at minimum:
 *
 *   1. An account with a licensed originator / BaaS partner. Common choices:
 *        • Increase              — direct ACH origination, developer-first
 *        • Modern Treasury       — payment ops layer over your own bank
 *        • Column                — nationally chartered bank with an API
 *        • Stripe Treasury/Connect — embedded payouts
 *        • Dwolla + Plaid        — ACH transfers with tokenized bank links
 *   2. A signed origination agreement and ODFI underwriting approval.
 *   3. NACHA authorization on file from every employee you credit
 *      (a signed direct-deposit form satisfies this).
 *   4. Same-day vs. next-day settlement windows and cutoff times configured.
 *   5. Return handling — R01/R02/R03 etc. must reverse the paycheck state.
 *
 * Do not point this at production until your processor has approved you. The
 * sandbox provider exists so the rest of the product is fully usable in the
 * meantime.
 *
 * ── Environment ───────────────────────────────────────────────────────────
 *   BANK_PROVIDER=ach
 *   ACH_API_BASE=https://api.your-processor.com
 *   ACH_API_KEY=...            (never commit this)
 *   ACH_ORIGINATOR_ID=...
 *   ACH_COMPANY_ENTRY_DESC=PAYROLL
 */

const BASE = process.env.ACH_API_BASE;
const KEY = process.env.ACH_API_KEY;

function requireConfig() {
  if (!BASE || !KEY) {
    throw new Error(
      'ACH provider selected but ACH_API_BASE / ACH_API_KEY are not set. ' +
        'Set them, or run with BANK_PROVIDER=sandbox for simulated payments.'
    );
  }
}

async function call(path, { method = 'GET', body } = {}) {
  requireConfig();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': body?.idempotencyKey ?? crypto.randomUUID(),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`ACH provider ${res.status}: ${text.slice(0, 500)}`);
  }
  return res.json();
}

export const achProvider = {
  name: 'ach',
  live: true,

  async createLinkSession({ userId } = {}) {
    // Plaid: POST /link/token/create
    return call('/link/token/create', {
      method: 'POST',
      body: { client_user_id: userId, products: ['auth'], country_codes: ['US'], language: 'en' },
    });
  },

  async exchangeLinkToken(publicToken) {
    // Plaid: POST /item/public_token/exchange, then /auth/get
    const exchanged = await call('/item/public_token/exchange', {
      method: 'POST',
      body: { public_token: publicToken },
    });
    const auth = await call('/auth/get', {
      method: 'POST',
      body: { access_token: exchanged.access_token },
    });
    return { accessToken: exchanged.access_token, accounts: auth.accounts ?? [] };
  },

  async verifyAccount(accessToken) {
    const res = await call(`/accounts/${encodeURIComponent(accessToken)}/verification`);
    return { status: res.status };
  },

  async getBalance(accessToken) {
    const res = await call('/accounts/balance/get', {
      method: 'POST',
      body: { access_token: accessToken },
    });
    const available = res.accounts?.[0]?.balances?.available ?? 0;
    return { availableCents: Math.round(available * 100) };
  },

  /**
   * One batch = one NACHA file. Each item is a PPD credit to an employee.
   */
  async submitBatch({ funding, items = [], effectiveDate, idempotencyKey }) {
    const res = await call('/ach/batches', {
      method: 'POST',
      body: {
        idempotencyKey,
        originator_id: process.env.ACH_ORIGINATOR_ID,
        company_entry_description: process.env.ACH_COMPANY_ENTRY_DESC ?? 'PAYROLL',
        standard_entry_class: 'PPD',
        funding_account_token: funding?.external_token,
        effective_date: effectiveDate,
        entries: items.map((i) => ({
          reference_id: i.id,
          destination_token: i.destinationToken,
          amount: i.amountCents,
          direction: 'credit',
          individual_name: i.employeeName,
        })),
      },
    });

    return {
      batchId: res.id,
      submittedAt: res.created_at,
      entries: (res.entries ?? []).map((e) => ({
        itemId: e.reference_id,
        providerRef: e.id,
        traceNumber: e.trace_number,
        status: mapStatus(e.status),
        amountCents: e.amount,
        effectiveDate: e.effective_date,
        submittedAt: res.created_at,
      })),
    };
  },

  async pollEntry(providerRef) {
    const e = await call(`/ach/entries/${encodeURIComponent(providerRef)}`);
    return {
      status: mapStatus(e.status),
      settledAt: e.settled_at ?? null,
      failureReason: e.return_code ?? null,
    };
  },
};

/** Normalize processor-specific vocabularies onto our payment status enum. */
function mapStatus(providerStatus) {
  const map = {
    pending: 'queued',
    pending_submission: 'queued',
    submitted: 'submitted',
    pending_approval: 'submitted',
    in_transit: 'in_transit',
    posted: 'settled',
    complete: 'settled',
    settled: 'settled',
    returned: 'returned',
    failed: 'failed',
    canceled: 'cancelled',
    cancelled: 'cancelled',
  };
  return map[providerStatus] ?? 'submitted';
}
