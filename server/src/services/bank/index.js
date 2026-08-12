/**
 * Bank / ACH provider abstraction.
 *
 * Every money-movement path in the app goes through this interface, so
 * swapping the sandbox for a real processor is a one-line config change and
 * never touches route or UI code.
 *
 *   BANK_PROVIDER=sandbox   (default) — simulated ACH, no real money moves
 *   BANK_PROVIDER=ach       — your real processor, wired in achProvider.js
 *
 * A provider implements:
 *   createLinkSession()                       -> { linkToken, expiresAt }
 *   exchangeLinkToken(publicToken)            -> { accessToken, accounts[] }
 *   verifyAccount(token)                      -> { status }
 *   getBalance(token)                         -> { availableCents }
 *   submitBatch({ funding, items, effectiveDate }) -> { batchId, entries[] }
 *   pollEntry(providerRef)                    -> { status, settledAt, failureReason }
 */

import { sandboxProvider } from './sandboxProvider.js';
import { achProvider } from './achProvider.js';

const PROVIDERS = {
  sandbox: sandboxProvider,
  ach: achProvider,
};

export function getProvider() {
  const name = process.env.BANK_PROVIDER || 'sandbox';
  const provider = PROVIDERS[name];
  if (!provider) {
    throw new Error(
      `Unknown BANK_PROVIDER "${name}". Available: ${Object.keys(PROVIDERS).join(', ')}`
    );
  }
  return provider;
}

export function providerName() {
  return process.env.BANK_PROVIDER || 'sandbox';
}

export function isLiveMoney() {
  return providerName() !== 'sandbox';
}

/**
 * NACHA standard return codes, used to render human-readable failures.
 */
export const RETURN_CODES = {
  R01: 'Insufficient funds',
  R02: 'Account closed',
  R03: 'No account / unable to locate account',
  R04: 'Invalid account number',
  R07: 'Authorization revoked by customer',
  R08: 'Payment stopped',
  R10: 'Customer advises not authorized',
  R16: 'Account frozen',
  R20: 'Non-transaction account',
  R29: 'Corporate customer advises not authorized',
};
