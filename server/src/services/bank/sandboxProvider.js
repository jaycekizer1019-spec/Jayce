/**
 * Sandbox bank provider.
 *
 * Simulates the full Plaid-style link flow and the NACHA ACH lifecycle
 * (queued -> submitted -> in_transit -> settled | returned) on an accelerated
 * clock, so the whole product is demoable end to end without a processor
 * account and without any real money moving.
 *
 * NOTHING HERE TOUCHES A REAL BANK. See achProvider.js to go live.
 */

import { randomBytes, createHash } from 'node:crypto';

const SETTLEMENT_MS = Number(process.env.SANDBOX_SETTLEMENT_MS ?? 20_000);
const RETURN_RATE = Number(process.env.SANDBOX_RETURN_RATE ?? 0);

/** Fake institutions the "link" modal can offer. */
export const SANDBOX_INSTITUTIONS = [
  { id: 'ins_chase', name: 'Chase', color: '#1667c8', routing: '021000021' },
  { id: 'ins_bofa', name: 'Bank of America', color: '#e11b34', routing: '026009593' },
  { id: 'ins_wells', name: 'Wells Fargo', color: '#d61f28', routing: '121000248' },
  { id: 'ins_citi', name: 'Citibank', color: '#0a5ec4', routing: '021000089' },
  { id: 'ins_usbank', name: 'U.S. Bank', color: '#1b3d6d', routing: '091000022' },
  { id: 'ins_pnc', name: 'PNC Bank', color: '#f58025', routing: '043000096' },
  { id: 'ins_capone', name: 'Capital One', color: '#004879', routing: '051405515' },
  { id: 'ins_ally', name: 'Ally Bank', color: '#6a1b9a', routing: '124003116' },
];

const token = (prefix) => `${prefix}_${randomBytes(16).toString('hex')}`;

function deterministicDigits(seed, n) {
  const hash = createHash('sha256').update(String(seed)).digest('hex');
  let out = '';
  for (const ch of hash) {
    if (out.length >= n) break;
    const d = parseInt(ch, 16);
    if (d < 10) out += String(d);
  }
  while (out.length < n) out += '0';
  return out;
}

export const sandboxProvider = {
  name: 'sandbox',
  live: false,

  async createLinkSession() {
    return {
      linkToken: token('link-sandbox'),
      expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      institutions: SANDBOX_INSTITUTIONS,
    };
  },

  /**
   * In a real Plaid flow the browser widget returns a short-lived public token
   * which the server exchanges for a long-lived access token. We mirror that
   * shape exactly so the swap is mechanical.
   */
  async exchangeLinkToken(publicToken, { institutionId, holderName } = {}) {
    const inst =
      SANDBOX_INSTITUTIONS.find((i) => i.id === institutionId) ?? SANDBOX_INSTITUTIONS[0];
    const seed = `${publicToken}:${inst.id}`;

    return {
      accessToken: token('access-sandbox'),
      institution: inst,
      accounts: [
        {
          id: token('acct'),
          name: `${inst.name} Checking`,
          type: 'checking',
          accountLast4: deterministicDigits(`${seed}:chk`, 4),
          routingLast4: inst.routing.slice(-4),
          routing: inst.routing,
          availableCents: 250_000_00 + (parseInt(deterministicDigits(seed, 6), 10) % 500_000_00),
          holderName: holderName ?? null,
        },
        {
          id: token('acct'),
          name: `${inst.name} Savings`,
          type: 'savings',
          accountLast4: deterministicDigits(`${seed}:sav`, 4),
          routingLast4: inst.routing.slice(-4),
          routing: inst.routing,
          availableCents: 50_000_00 + (parseInt(deterministicDigits(`${seed}:s`, 6), 10) % 200_000_00),
          holderName: holderName ?? null,
        },
      ],
    };
  },

  /** Instant in sandbox; real micro-deposit verification takes 1–2 business days. */
  async verifyAccount() {
    return { status: 'verified', verifiedAt: new Date().toISOString() };
  },

  async getBalance(accessToken) {
    const n = parseInt(deterministicDigits(accessToken, 7), 10);
    return { availableCents: 100_000_00 + (n % 900_000_00) };
  },

  /**
   * Submit a batch of credits. Returns one entry per item with a NACHA-style
   * trace number. Settlement is simulated by the poller.
   */
  async submitBatch({ items = [], effectiveDate }) {
    const batchId = token('batch-sandbox');
    const submittedAt = new Date().toISOString();

    const entries = items.map((item, idx) => ({
      itemId: item.id,
      providerRef: token('ach-sandbox'),
      traceNumber: `${deterministicDigits(batchId, 8)}${String(idx + 1).padStart(7, '0')}`,
      status: 'submitted',
      amountCents: item.amountCents,
      effectiveDate: effectiveDate ?? nextBusinessDay(),
      submittedAt,
      // Sandbox bookkeeping — when this entry flips to settled/returned.
      _settleAt: Date.now() + SETTLEMENT_MS,
      _willReturn: RETURN_RATE > 0 && Math.random() < RETURN_RATE,
    }));

    return { batchId, submittedAt, entries };
  },

  /**
   * The route layer stores `_settleAt` on the payment row's provider_ref
   * metadata; here we just decide based on elapsed time.
   */
  async pollEntry(providerRef, { submittedAt, willReturn = false } = {}) {
    const elapsed = Date.now() - new Date(submittedAt ?? Date.now()).getTime();

    if (elapsed < SETTLEMENT_MS * 0.4) {
      return { status: 'submitted' };
    }
    if (elapsed < SETTLEMENT_MS) {
      return { status: 'in_transit' };
    }
    if (willReturn) {
      return { status: 'returned', failureReason: 'R01', settledAt: new Date().toISOString() };
    }
    return { status: 'settled', settledAt: new Date().toISOString() };
  },
};

/** ACH doesn't settle on weekends. Nudge to the next weekday. */
export function nextBusinessDay(from = new Date()) {
  const d = new Date(from);
  d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}
