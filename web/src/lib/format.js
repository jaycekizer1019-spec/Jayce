/** Formatting helpers. Money is always integer cents on the wire. */

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const usdWhole = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 0,
});
const compact = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1,
});

export const money = (cents) => usd.format((cents ?? 0) / 100);
export const moneyWhole = (cents) => usdWhole.format((cents ?? 0) / 100);
export const moneyCompact = (cents) => compact.format((cents ?? 0) / 100);

/** Money with the sign made explicit — for deltas. */
export const moneySigned = (cents) => `${cents >= 0 ? '+' : '−'}${money(Math.abs(cents ?? 0))}`;

export const hours = (h) => `${(Math.round((h ?? 0) * 100) / 100).toLocaleString('en-US')}h`;

export const percent = (value, digits = 1) =>
  `${((value ?? 0) * 100).toFixed(digits)}%`;

export const number = (n) => (n ?? 0).toLocaleString('en-US');

/** Parse a user-typed dollar string into integer cents. */
export function parseMoney(input) {
  if (input === '' || input === null || input === undefined) return 0;
  const cleaned = String(input).replace(/[^0-9.-]/g, '');
  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

/** Cents -> a plain editable string like "1234.56". */
export const centsToInput = (cents) => ((cents ?? 0) / 100).toFixed(2);

// ── dates ──────────────────────────────────────────────────────────────────

const DATE_OPTS = { month: 'short', day: 'numeric', year: 'numeric' };

export function formatDate(value, opts = DATE_OPTS) {
  if (!value) return '—';
  const d = value.length === 10 ? new Date(`${value}T12:00:00`) : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', opts);
}

export const formatDateShort = (value) => formatDate(value, { month: 'short', day: 'numeric' });

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

export function formatTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** "3 days ago", "in 2 weeks". */
export function relative(value) {
  if (!value) return '—';
  const d = value.length === 10 ? new Date(`${value}T12:00:00`) : new Date(value);
  const diffMs = d.getTime() - Date.now();
  const abs = Math.abs(diffMs);
  const rtf = new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' });

  const units = [
    ['year', 31_536_000_000], ['month', 2_592_000_000], ['week', 604_800_000],
    ['day', 86_400_000], ['hour', 3_600_000], ['minute', 60_000],
  ];
  for (const [unit, ms] of units) {
    if (abs >= ms) return rtf.format(Math.round(diffMs / ms), unit);
  }
  return 'just now';
}

/** Elapsed time since a clock-in, as "6h 24m". */
export function elapsed(since) {
  if (!since) return '—';
  const ms = Date.now() - new Date(since).getTime();
  if (ms < 0) return '0m';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

// ── date keys ──────────────────────────────────────────────────────────────

export const toDateKey = (d) => {
  const dt = d instanceof Date ? d : new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

export const today = () => toDateKey(new Date());

export function addDays(dateKey, days) {
  const d = new Date(`${dateKey}T12:00:00`);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

export function startOfWeek(date, weekStartsOn = 0) {
  const d = new Date(date);
  const diff = (d.getDay() - weekStartsOn + 7) % 7;
  d.setDate(d.getDate() - diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Datetime-local input value from an ISO string. */
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ── labels ─────────────────────────────────────────────────────────────────

export const initials = (name) =>
  (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || '?';

export const titleCase = (s) =>
  String(s ?? '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export const FILING_LABELS = {
  single: 'Single or married filing separately',
  married_joint: 'Married filing jointly',
  head_of_household: 'Head of household',
};

export const STATUS_TONE = {
  active: 'ok', onboarding: 'info', leave: 'warn', terminated: 'neutral',
  draft: 'neutral', calculated: 'info', approved: 'brand', funding: 'warn',
  paid: 'ok', failed: 'bad', cancelled: 'neutral',
  queued: 'neutral', submitted: 'info', in_transit: 'warn', settled: 'ok', returned: 'bad',
  pending: 'warn', denied: 'bad',
  published: 'ok', completed: 'neutral', scheduled: 'info',
  verified: 'ok', verifying: 'warn', disconnected: 'neutral',
};

export const tone = (status) => STATUS_TONE[status] ?? 'neutral';

/** Deterministic gradient per person so avatars stay stable across renders. */
const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #67e8f9, #6366f1)',
  'linear-gradient(135deg, #a855f7, #ec4899)',
  'linear-gradient(135deg, #34d399, #06b6d4)',
  'linear-gradient(135deg, #fbbf24, #f97316)',
  'linear-gradient(135deg, #818cf8, #a855f7)',
  'linear-gradient(135deg, #f472b6, #8b5cf6)',
  'linear-gradient(135deg, #2dd4bf, #3b82f6)',
  'linear-gradient(135deg, #fb7185, #f59e0b)',
];

export function avatarGradient(seed) {
  const key = String(seed ?? '');
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) & 0xffffffff;
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}
