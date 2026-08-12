/** Thin fetch wrapper. Session lives in an httpOnly cookie; the bearer token
 *  is a fallback for non-cookie contexts. */

const TOKEN_KEY = 'aurum.token';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(token) {
  try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ }
}

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function request(method, path, body) {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return null;

  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }

  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.details);
  }
  return data;
}

const qs = (params) => {
  const clean = Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return clean.length ? `?${new URLSearchParams(clean)}` : '';
};

export const api = {
  get: (path, params) => request('GET', `${path}${qs(params)}`),
  post: (path, body) => request('POST', path, body),
  put: (path, body) => request('PUT', path, body),
  del: (path, params) => request('DELETE', `${path}${qs(params)}`),
};

// ── endpoint map ───────────────────────────────────────────────────────────

export const Auth = {
  bootstrapStatus: () => api.get('/auth/bootstrap'),
  bootstrap: (body) => api.post('/auth/bootstrap', body),
  login: (body) => api.post('/auth/login', body),
  logout: () => api.post('/auth/logout'),
  me: () => api.get('/auth/me'),
  users: () => api.get('/auth/users'),
  createUser: (body) => api.post('/auth/users', body),
};

export const Employees = {
  list: (params) => api.get('/employees', params),
  meta: () => api.get('/employees/meta'),
  get: (id) => api.get(`/employees/${id}`),
  create: (body) => api.post('/employees', body),
  update: (id, body) => api.put(`/employees/${id}`, body),
  remove: (id) => api.del(`/employees/${id}`),
  tax: (id) => api.get(`/employees/${id}/tax`),
  saveTax: (id, body) => api.put(`/employees/${id}/tax`, body),
  addDeduction: (id, body) => api.post(`/employees/${id}/deductions`, body),
  removeDeduction: (id, dId) => api.del(`/employees/${id}/deductions/${dId}`),
};

export const Time = {
  list: (params) => api.get('/timesheets', params),
  active: () => api.get('/timesheets/active'),
  summary: (params) => api.get('/timesheets/summary', params),
  create: (body) => api.post('/timesheets', body),
  update: (id, body) => api.put(`/timesheets/${id}`, body),
  remove: (id) => api.del(`/timesheets/${id}`),
  clockIn: (body) => api.post('/timesheets/clock-in', body),
  clockOut: (body) => api.post('/timesheets/clock-out', body),
  approve: (ids) => api.post('/timesheets/approve', { ids }),
};

export const Schedule = {
  shifts: (params) => api.get('/schedule/shifts', params),
  calendar: (params) => api.get('/schedule/calendar', params),
  createShift: (body) => api.post('/schedule/shifts', body),
  updateShift: (id, body) => api.put(`/schedule/shifts/${id}`, body),
  removeShift: (id, scope) => api.del(`/schedule/shifts/${id}`, { scope }),
  publish: (body) => api.post('/schedule/publish', body),
  convertToTime: (body) => api.post('/schedule/convert-to-time', body),
  timeOff: (params) => api.get('/schedule/time-off', params),
  requestTimeOff: (body) => api.post('/schedule/time-off', body),
  decideTimeOff: (id, decision) => api.post(`/schedule/time-off/${id}/decision`, { decision }),
};

export const Payroll = {
  nextPeriod: () => api.get('/payroll/next-period'),
  runs: (params) => api.get('/payroll/runs', params),
  run: (id) => api.get(`/payroll/runs/${id}`),
  createRun: (body) => api.post('/payroll/runs', body),
  calculate: (id, body) => api.post(`/payroll/runs/${id}/calculate`, body ?? {}),
  preview: (body) => api.post('/payroll/preview', body),
  approve: (id) => api.post(`/payroll/runs/${id}/approve`),
  cancel: (id) => api.post(`/payroll/runs/${id}/cancel`),
  removeRun: (id) => api.del(`/payroll/runs/${id}`),
  paycheck: (id) => api.get(`/payroll/paychecks/${id}`),
};

export const Banking = {
  provider: () => api.get('/banking/provider'),
  linkSession: () => api.post('/banking/link/session'),
  exchange: (body) => api.post('/banking/link/exchange', body),
  manual: (body) => api.post('/banking/accounts/manual', body),
  verify: (id) => api.post(`/banking/accounts/${id}/verify`),
  funding: () => api.get('/banking/funding'),
  setPrimary: (id) => api.post(`/banking/funding/${id}/primary`),
  refresh: (id) => api.post(`/banking/funding/${id}/refresh`),
  disconnect: (id) => api.del(`/banking/funding/${id}`),
  removeAccount: (id) => api.del(`/banking/accounts/${id}`),
  preflight: (runId) => api.get(`/banking/runs/${runId}/preflight`),
  disburse: (runId, body) => api.post(`/banking/runs/${runId}/disburse`, body),
  sync: () => api.post('/banking/payments/sync'),
  payments: (params) => api.get('/banking/payments', params),
};

export const Reports = {
  dashboard: () => api.get('/reports/dashboard'),
  register: (runId) => api.get(`/reports/register/${runId}`),
  taxLiability: (params) => api.get('/reports/tax-liability', params),
  ytd: (params) => api.get('/reports/ytd', params),
  labor: (params) => api.get('/reports/labor', params),
  audit: (params) => api.get('/reports/audit', params),
};

export const Company = {
  get: () => api.get('/company'),
  update: (body) => api.put('/company', body),
};
