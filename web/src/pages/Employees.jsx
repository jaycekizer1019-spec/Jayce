import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import {
  Badge, Button, Card, Checkbox, Empty, Field, Input, LoadingBlock, Modal, Money,
  MoneyInput, PersonCell, Select, StatusBadge, Tabs, useToast,
} from '../components/UI.jsx';
import { IconBank, IconPlus, IconSearch, IconUsers } from '../components/Icons.jsx';
import { useAsync, useDebounced } from '../lib/useAsync.js';
import { Employees } from '../lib/api.js';
import { money, titleCase } from '../lib/format.js';
import { useCan } from '../lib/auth.jsx';

const BLANK = {
  firstName: '', lastName: '', preferredName: '', email: '', phone: '',
  status: 'active', workerType: 'w2', jobTitle: '', department: '', location: '',
  payType: 'hourly', payRateCents: 0, standardHours: 40, exemptFromOt: false,
  hiredOn: new Date().toISOString().slice(0, 10),
  addressLine1: '', city: '', state: 'TX', postalCode: '',
};

export default function EmployeesPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const canEdit = useCan('manager');
  const [params, setParams] = useSearchParams();

  const [query, setQuery] = useState(params.get('q') ?? '');
  const [status, setStatus] = useState('all');
  const [department, setDepartment] = useState('all');
  const [adding, setAdding] = useState(false);

  const debouncedQuery = useDebounced(query, 280);

  const { data, loading, reload } = useAsync(
    () => Employees.list({ q: debouncedQuery, status, department }),
    [debouncedQuery, status, department]
  );
  const { data: meta } = useAsync(() => Employees.meta(), []);

  const employees = data?.employees ?? [];

  const counts = useMemo(() => {
    const all = employees.length;
    return {
      all,
      payroll: employees.reduce((s, e) => s + (e.pay_type === 'salary' ? e.pay_rate_cents / 26 : e.pay_rate_cents * 80), 0),
      noBank: employees.filter((e) => e.status === 'active' && e.verified_accounts === 0).length,
    };
  }, [employees]);

  const onSearch = (value) => {
    setQuery(value);
    if (value) setParams({ q: value }, { replace: true });
    else setParams({}, { replace: true });
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-head__title">Employees</h1>
          <p className="page-head__sub">
            Records, pay rates, tax withholding, and direct-deposit details. Selecting someone
            opens their full profile, including the W-4 that drives their withholding.
          </p>
        </div>
        {canEdit && (
          <Button variant="primary" icon={IconPlus} onClick={() => setAdding(true)}>
            Add employee
          </Button>
        )}
      </div>

      {counts.noBank > 0 && (
        <div className="banner banner--warn mb-16">
          <span className="banner__icon"><IconBank size={16} /></span>
          <div>
            <strong>{counts.noBank} active {counts.noBank === 1 ? 'employee has' : 'employees have'} no verified bank account.</strong>
            {' '}They'll be issued paper checks until direct deposit is set up.
          </div>
        </div>
      )}

      <Card pad={false}>
        <div className="card__head" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="search" style={{ minWidth: 220 }}>
            <span className="search__icon"><IconSearch size={15} /></span>
            <input
              className="input"
              placeholder="Search by name, title, or email…"
              value={query}
              onChange={(e) => onSearch(e.target.value)}
            />
          </div>

          <div className="row gap-8 wrap">
            <Select value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 150 }}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="onboarding">Onboarding</option>
              <option value="leave">On leave</option>
              <option value="terminated">Terminated</option>
            </Select>

            <Select value={department} onChange={(e) => setDepartment(e.target.value)} style={{ width: 170 }}>
              <option value="all">All departments</option>
              {(meta?.departments ?? []).map((d) => <option key={d} value={d}>{d}</option>)}
            </Select>
          </div>
        </div>

        {loading ? (
          <LoadingBlock label="Loading employees…" />
        ) : employees.length === 0 ? (
          <Empty
            icon={IconUsers}
            title={query ? 'No matches' : 'No employees yet'}
            text={query ? `Nothing matched "${query}".` : 'Add your first employee to start running payroll.'}
            action={canEdit && !query ? <Button variant="primary" icon={IconPlus} onClick={() => setAdding(true)}>Add employee</Button> : null}
          />
        ) : (
          <div className="table-wrap">
            <table className="table table--clickable">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Department</th>
                  <th>Type</th>
                  <th className="right">Pay rate</th>
                  <th>Tax state</th>
                  <th>Deposit</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {employees.map((e) => (
                  <tr key={e.id} onClick={() => navigate(`/employees/${e.id}`)}>
                    <td>
                      <PersonCell
                        name={e.display_name}
                        seed={e.avatar_seed}
                        sub={e.job_title ?? e.employee_number}
                      />
                    </td>
                    <td className="small muted">{e.department ?? '—'}</td>
                    <td>
                      <Badge variant={e.worker_type === '1099' ? 'info' : 'neutral'}>
                        {e.worker_type === '1099' ? '1099' : 'W-2'} · {titleCase(e.pay_type)}
                      </Badge>
                    </td>
                    <td className="money">
                      {e.pay_type === 'salary'
                        ? <>{money(e.pay_rate_cents)}<span className="dim tiny">/yr</span></>
                        : <>{money(e.pay_rate_cents)}<span className="dim tiny">/hr</span></>}
                    </td>
                    <td className="small muted">{e.state_code ?? '—'}</td>
                    <td>
                      {e.verified_accounts > 0
                        ? <Badge variant="ok" dot>Linked</Badge>
                        : <Badge variant="neutral">Paper check</Badge>}
                    </td>
                    <td><StatusBadge status={e.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AddEmployeeModal
        open={adding}
        onClose={() => setAdding(false)}
        states={meta?.states ?? []}
        departments={meta?.departments ?? []}
        onCreated={(emp) => {
          setAdding(false);
          toast.success('Employee added', `${emp.display_name} is on the roster. Add their W-4 next.`);
          reload();
          navigate(`/employees/${emp.id}`);
        }}
      />
    </div>
  );
}

// ── add modal ──────────────────────────────────────────────────────────────

function AddEmployeeModal({ open, onClose, onCreated, states, departments }) {
  const toast = useToast();
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const setInput = (key) => (e) => set(key)(e.target.value);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        ...form,
        payRateCents: Number(form.payRateCents),
        standardHours: Number(form.standardHours),
      };
      const { employee } = await Employees.create(payload);
      setForm(BLANK);
      onCreated(employee);
    } catch (err) {
      toast.error('Could not add employee', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add an employee"
      subtitle="You can fill in tax withholding and bank details right after this."
      size="wide"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} loading={busy}>Add employee</Button>
        </>
      }
    >
      <form onSubmit={submit} className="col gap-20">
        <fieldset className="fieldset">
          <legend className="fieldset__legend">Identity</legend>
          <div className="form-grid">
            <Field label="First name" required>
              <Input value={form.firstName} onChange={setInput('firstName')} required />
            </Field>
            <Field label="Last name" required>
              <Input value={form.lastName} onChange={setInput('lastName')} required />
            </Field>
            <Field label="Preferred name" hint="Shown throughout the app if set.">
              <Input value={form.preferredName} onChange={setInput('preferredName')} />
            </Field>
            <Field label="Work email">
              <Input type="email" value={form.email} onChange={setInput('email')} />
            </Field>
            <Field label="Phone">
              <Input value={form.phone} onChange={setInput('phone')} />
            </Field>
            <Field label="Hire date">
              <Input type="date" value={form.hiredOn} onChange={setInput('hiredOn')} />
            </Field>
          </div>
        </fieldset>

        <fieldset className="fieldset">
          <legend className="fieldset__legend">Role</legend>
          <div className="form-grid">
            <Field label="Job title">
              <Input value={form.jobTitle} onChange={setInput('jobTitle')} placeholder="Fulfillment Associate" />
            </Field>
            <Field label="Department">
              <Input
                value={form.department}
                onChange={setInput('department')}
                list="dept-options"
                placeholder="Warehouse"
              />
              <datalist id="dept-options">
                {departments.map((d) => <option key={d} value={d} />)}
              </datalist>
            </Field>
            <Field label="Work location">
              <Input value={form.location} onChange={setInput('location')} placeholder="Austin HQ" />
            </Field>
            <Field label="Worker type" hint="1099 contractors have no withholding.">
              <Select value={form.workerType} onChange={setInput('workerType')}>
                <option value="w2">W-2 employee</option>
                <option value="1099">1099 contractor</option>
              </Select>
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={setInput('status')}>
                <option value="active">Active</option>
                <option value="onboarding">Onboarding</option>
                <option value="leave">On leave</option>
              </Select>
            </Field>
          </div>
        </fieldset>

        <fieldset className="fieldset">
          <legend className="fieldset__legend">Compensation</legend>
          <div className="form-grid">
            <Field label="Pay type">
              <Select value={form.payType} onChange={setInput('payType')}>
                <option value="hourly">Hourly</option>
                <option value="salary">Salary</option>
              </Select>
            </Field>
            <Field
              label={form.payType === 'salary' ? 'Annual salary' : 'Hourly rate'}
              required
            >
              <MoneyInput valueCents={form.payRateCents} onChangeCents={set('payRateCents')} />
            </Field>
            <Field label="Standard hours / week">
              <Input
                type="number" min="0" max="168" step="0.5"
                value={form.standardHours}
                onChange={(e) => set('standardHours')(e.target.value)}
              />
            </Field>
            <div className="field" style={{ justifyContent: 'flex-end', paddingBottom: 8 }}>
              <Checkbox
                checked={form.exemptFromOt}
                onChange={set('exemptFromOt')}
                label="Exempt from overtime"
                hint="Salaried staff are treated as exempt automatically."
              />
            </div>
          </div>
        </fieldset>

        <fieldset className="fieldset">
          <legend className="fieldset__legend">Home address</legend>
          <div className="form-grid">
            <Field label="Street" className="span-2">
              <Input value={form.addressLine1} onChange={setInput('addressLine1')} />
            </Field>
            <Field label="City">
              <Input value={form.city} onChange={setInput('city')} />
            </Field>
            <Field label="State" hint="Sets the default withholding state.">
              <Select value={form.state} onChange={setInput('state')}>
                {states.map((s) => <option key={s.code} value={s.code}>{s.code} — {s.name}</option>)}
              </Select>
            </Field>
            <Field label="ZIP">
              <Input value={form.postalCode} onChange={setInput('postalCode')} />
            </Field>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
