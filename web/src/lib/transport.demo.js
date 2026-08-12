/**
 * Static transport for the published preview build.
 *
 * Serves a snapshot of the seeded API so the whole interface can be browsed
 * without a server. Reads resolve from fixtures; writes are refused with a
 * clear message rather than faking success, because a preview that pretends to
 * save things is worse than one that says it can't.
 *
 * Only `vite.demo.config.js` aliases this in — the shipped app never sees it.
 */

import FIXTURES from './demoFixtures.json';

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const getToken = () => 'demo';
export const setToken = () => {};
export const IS_DEMO = true;

const READ_ONLY =
  'This is a static preview, so changes are not saved. Clone the repo and run it locally to use the full app.';

/** Endpoints that must appear to work for the preview to be navigable at all. */
const ALLOWED_WRITES = {
  '/auth/login': () => FIXTURES['/auth/me'],
  '/auth/logout': () => ({ ok: true }),
  '/banking/payments/sync': () => ({ checked: 0, changed: 0 }),
};

function splitPath(path) {
  const [base, query = ''] = path.split('?');
  return { base, params: new URLSearchParams(query) };
}

export async function send(method, path, body) {
  // Keep the UI's loading states visible rather than resolving instantly.
  await new Promise((r) => setTimeout(r, 90));

  const { base, params } = splitPath(path);

  if (method !== 'GET') {
    const allowed = ALLOWED_WRITES[base];
    if (allowed) return allowed(body);
    throw new ApiError(READ_ONLY, 403);
  }

  const fixture = FIXTURES[base];
  if (!fixture) throw new ApiError(`No preview data for ${base}`, 404);

  // A few endpoints are worth filtering client-side so the obvious
  // interactions — search, status filters, date ranges — actually respond.
  switch (base) {
    case '/employees':
      return { employees: filterEmployees(fixture.employees, params) };
    case '/timesheets':
      return filterTimesheets(fixture, params);
    case '/schedule/time-off':
      return filterTimeOff(fixture, params);
    case '/payroll/runs':
      return filterRuns(fixture, params);
    case '/banking/payments':
      return filterPayments(fixture, params);
    default:
      return fixture;
  }
}

function filterEmployees(employees, params) {
  const q = (params.get('q') ?? '').trim().toLowerCase();
  const status = params.get('status');
  const department = params.get('department');

  return employees.filter((e) => {
    if (status && status !== 'all' && e.status !== status) return false;
    if (department && department !== 'all' && e.department !== department) return false;
    if (!q) return true;
    return [e.display_name, e.email, e.job_title, e.department, e.employee_number]
      .filter(Boolean)
      .some((field) => String(field).toLowerCase().includes(q));
  });
}

function filterTimesheets(fixture, params) {
  const from = params.get('from');
  const to = params.get('to');
  const employeeId = params.get('employeeId');
  const approved = params.get('approved');

  const entries = fixture.entries.filter((t) => {
    if (from && t.work_date < from) return false;
    if (to && t.work_date > to) return false;
    if (employeeId && t.employee_id !== employeeId) return false;
    if (approved === 'true' && !t.approved) return false;
    if (approved === 'false' && t.approved) return false;
    return true;
  });

  let totalHours = 0;
  let unapproved = 0;
  const byCategory = {};
  for (const e of entries) {
    totalHours += e.hours;
    if (!e.approved) unapproved += 1;
    byCategory[e.category] = (byCategory[e.category] ?? 0) + e.hours;
  }

  return {
    entries,
    summary: {
      totalHours: Math.round(totalHours * 100) / 100,
      count: entries.length,
      unapproved,
      byCategory,
    },
  };
}

function filterTimeOff(fixture, params) {
  const status = params.get('status');
  if (!status || status === 'all') return fixture;
  return { requests: fixture.requests.filter((r) => r.status === status) };
}

function filterRuns(fixture, params) {
  const status = params.get('status');
  if (!status || status === 'all') return fixture;
  return { runs: fixture.runs.filter((r) => r.status === status) };
}

function filterPayments(fixture, params) {
  const status = params.get('status');
  const runId = params.get('runId');
  return {
    payments: fixture.payments.filter((p) => {
      if (status && status !== 'all' && p.status !== status) return false;
      if (runId && p.pay_run_id !== runId) return false;
      return true;
    }),
  };
}
