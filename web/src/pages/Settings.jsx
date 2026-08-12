import { useEffect, useState } from 'react';

import {
  Avatar, Badge, Banner, Button, Card, Field, Input, KV, LoadingBlock, Modal,
  Select, Tabs, useToast,
} from '../components/UI.jsx';
import { IconPlus, IconShield, IconUsers } from '../components/Icons.jsx';
import { useAsync } from '../lib/useAsync.js';
import { Auth, Company } from '../lib/api.js';
import { formatDateTime, money, percent, titleCase } from '../lib/format.js';
import { useAuth, useCan } from '../lib/auth.jsx';

export default function SettingsPage() {
  const [tab, setTab] = useState('company');

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-head__title">Settings</h1>
          <p className="page-head__sub">
            Company details, pay frequency, overtime rules, and who has access.
          </p>
        </div>
      </div>

      <div className="mb-16">
        <Tabs
          tabs={[
            { value: 'company', label: 'Company & payroll rules' },
            { value: 'users', label: 'Users & access' },
            { value: 'tax', label: 'Tax constants' },
          ]}
          value={tab}
          onChange={setTab}
          variant="tabs--line"
        />
      </div>

      {tab === 'company' && <CompanyTab />}
      {tab === 'users' && <UsersTab />}
      {tab === 'tax' && <TaxConstantsTab />}
    </div>
  );
}

// ── company ────────────────────────────────────────────────────────────────

function CompanyTab() {
  const toast = useToast();
  const canEdit = useCan('admin');
  const { data, loading, reload } = useAsync(() => Company.get(), []);

  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data?.company) setForm(toForm(data.company));
  }, [data]);

  if (loading || !form) return <LoadingBlock label="Loading settings…" />;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async () => {
    setBusy(true);
    try {
      await Company.update({
        ...form,
        overtimeThreshold: Number(form.overtimeThreshold),
        overtimeMultiplier: Number(form.overtimeMultiplier),
        doubletimeThreshold: form.doubletimeThreshold === '' ? null : Number(form.doubletimeThreshold),
        doubletimeMultiplier: Number(form.doubletimeMultiplier),
        sutaRate: Number(form.sutaRate) / 100,
        sutaWageBase: Math.round(Number(form.sutaWageBase) * 100),
      });
      toast.success('Settings saved', 'New rules apply to the next pay run you calculate.');
      reload();
    } catch (err) {
      toast.error('Could not save', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid--sidebar">
      <div className="col gap-16">
        <Card title="Company details">
          <div className="form-grid">
            <Field label="Legal name" required className="span-2">
              <Input value={form.legalName} onChange={set('legalName')} disabled={!canEdit} />
            </Field>
            <Field label="Doing business as">
              <Input value={form.dba} onChange={set('dba')} disabled={!canEdit} />
            </Field>
            <Field label="EIN" hint="Federal employer identification number.">
              <Input value={form.ein} onChange={set('ein')} placeholder="00-0000000" disabled={!canEdit} />
            </Field>
            <Field label="Street" className="span-2">
              <Input value={form.addressLine1} onChange={set('addressLine1')} disabled={!canEdit} />
            </Field>
            <Field label="City"><Input value={form.city} onChange={set('city')} disabled={!canEdit} /></Field>
            <Field label="State"><Input value={form.state} onChange={set('state')} maxLength={2} disabled={!canEdit} /></Field>
            <Field label="ZIP"><Input value={form.postalCode} onChange={set('postalCode')} disabled={!canEdit} /></Field>
            <Field label="Phone"><Input value={form.phone} onChange={set('phone')} disabled={!canEdit} /></Field>
          </div>
        </Card>

        <Card title="Payroll rules" subtitle="These drive how every paycheck is calculated.">
          <div className="form-grid">
            <Field label="Pay frequency" hint="Determines periods per year for withholding.">
              <Select value={form.payFrequency} onChange={set('payFrequency')} disabled={!canEdit}>
                <option value="weekly">Weekly (52/yr)</option>
                <option value="biweekly">Biweekly (26/yr)</option>
                <option value="semimonthly">Semi-monthly (24/yr)</option>
                <option value="monthly">Monthly (12/yr)</option>
              </Select>
            </Field>

            <Field label="Overtime after (hours/week)" hint="FLSA default is 40.">
              <Input type="number" min="0" max="168" step="0.5" value={form.overtimeThreshold} onChange={set('overtimeThreshold')} disabled={!canEdit} />
            </Field>

            <Field label="Overtime multiplier">
              <Input type="number" min="1" max="5" step="0.1" value={form.overtimeMultiplier} onChange={set('overtimeMultiplier')} disabled={!canEdit} />
            </Field>

            <Field label="Double time after (hours/week)" hint="Leave blank to disable. California uses 12/day.">
              <Input type="number" min="0" max="168" step="0.5" value={form.doubletimeThreshold} onChange={set('doubletimeThreshold')} disabled={!canEdit} />
            </Field>

            <Field label="Double time multiplier">
              <Input type="number" min="1" max="5" step="0.1" value={form.doubletimeMultiplier} onChange={set('doubletimeMultiplier')} disabled={!canEdit} />
            </Field>

            <Field label="SUTA rate (%)" hint="Your state unemployment experience rate.">
              <Input type="number" min="0" max="20" step="0.01" value={form.sutaRate} onChange={set('sutaRate')} disabled={!canEdit} />
            </Field>

            <Field label="SUTA wage base ($)" hint="Per-employee annual cap for state unemployment.">
              <Input type="number" min="0" step="100" value={form.sutaWageBase} onChange={set('sutaWageBase')} disabled={!canEdit} />
            </Field>
          </div>

          {canEdit && (
            <div className="row" style={{ marginTop: 20, justifyContent: 'flex-end' }}>
              <Button variant="primary" onClick={save} loading={busy}>Save settings</Button>
            </div>
          )}
        </Card>
      </div>

      <div className="col gap-16">
        <Card title="Current configuration">
          <KV k="Pay frequency" v={titleCase(data.company.pay_frequency)} />
          <KV k="Periods per year" v={{ weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }[data.company.pay_frequency]} />
          <KV k="Overtime" v={`${data.company.overtime_multiplier}× after ${data.company.overtime_threshold}h/wk`} />
          <KV k="Double time" v={data.company.doubletime_threshold ? `${data.company.doubletime_multiplier}× after ${data.company.doubletime_threshold}h/wk` : 'Off'} />
          <KV k="SUTA" v={`${(data.company.suta_rate * 100).toFixed(2)}% to ${money(data.company.suta_wage_base)}`} />
          <KV k="Tax year" v={data.taxYear} />
        </Card>

        <Card title="A note on compliance">
          <p className="small muted" style={{ lineHeight: 1.65 }}>
            Aurum computes withholding and produces the numbers you owe, but it does not file
            returns or remit deposits. You are still responsible for EFTPS deposits, Forms 941
            and 940, state filings, and W-2 distribution.
          </p>
          <p className="small muted" style={{ lineHeight: 1.65, marginTop: 10 }}>
            Tax tables are versioned in <code>server/src/services/taxEngine.js</code> and need
            refreshing each January.
          </p>
        </Card>
      </div>
    </div>
  );
}

function toForm(c) {
  return {
    legalName: c.legal_name ?? '', dba: c.dba ?? '', ein: c.ein ?? '',
    addressLine1: c.address_line1 ?? '', addressLine2: c.address_line2 ?? '',
    city: c.city ?? '', state: c.state ?? '', postalCode: c.postal_code ?? '',
    phone: c.phone ?? '', payFrequency: c.pay_frequency,
    overtimeThreshold: c.overtime_threshold, overtimeMultiplier: c.overtime_multiplier,
    doubletimeThreshold: c.doubletime_threshold ?? '', doubletimeMultiplier: c.doubletime_multiplier,
    sutaRate: (c.suta_rate * 100).toFixed(2),
    sutaWageBase: (c.suta_wage_base / 100).toFixed(0),
  };
}

// ── users ──────────────────────────────────────────────────────────────────

function UsersTab() {
  const toast = useToast();
  const { user } = useAuth();
  const canInvite = useCan('admin');
  const { data, loading, reload } = useAsync(() => Auth.users(), []);

  const [inviting, setInviting] = useState(false);
  const [form, setForm] = useState({ fullName: '', email: '', password: '', role: 'manager' });
  const [busy, setBusy] = useState(false);

  const invite = async () => {
    setBusy(true);
    try {
      await Auth.createUser(form);
      toast.success('User added', `${form.email} can sign in now.`);
      setInviting(false);
      setForm({ fullName: '', email: '', password: '', role: 'manager' });
      reload();
    } catch (err) {
      toast.error('Could not add the user', err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingBlock label="Loading users…" />;

  const ROLE_TONE = { owner: 'brand', admin: 'info', manager: 'neutral', viewer: 'neutral' };

  return (
    <div className="grid grid--sidebar">
      <Card
        title="Users"
        subtitle={`${data?.users?.length ?? 0} with access`}
        actions={canInvite && <Button size="sm" icon={IconPlus} onClick={() => setInviting(true)}>Add user</Button>}
        pad={false}
      >
        <div style={{ padding: 12 }}>
          {(data?.users ?? []).map((u) => (
            <div className="list-row" key={u.id}>
              <Avatar name={u.full_name} seed={u.avatar_seed} size="sm" />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row gap-8">
                  <span className="small" style={{ fontWeight: 570 }}>{u.full_name}</span>
                  {u.id === user.id && <Badge variant="ok">You</Badge>}
                </div>
                <div className="tiny dim truncate">{u.email}</div>
              </div>
              <div className="text-right">
                <Badge variant={ROLE_TONE[u.role]}>{titleCase(u.role)}</Badge>
                <div className="tiny dim" style={{ marginTop: 3 }}>
                  {u.last_login_at ? `Last in ${formatDateTime(u.last_login_at)}` : 'Never signed in'}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="What each role can do">
        <div className="col gap-14 small">
          {[
            ['Owner', 'Everything, including managing other owners.'],
            ['Admin', 'Approve pay runs, move money, connect banks, change company settings.'],
            ['Manager', 'Add employees, edit W-4s, log and approve time, build schedules, calculate runs.'],
            ['Viewer', 'Read-only access to everything.'],
          ].map(([role, text]) => (
            <div key={role}>
              <div className="row gap-8">
                <IconShield size={14} style={{ color: 'var(--cyan-hi)' }} />
                <strong>{role}</strong>
              </div>
              <div className="tiny dim" style={{ marginTop: 2, paddingLeft: 22 }}>{text}</div>
            </div>
          ))}
        </div>

        <div style={{ marginTop: 16 }}>
          <Banner variant="info">
            Approving a pay run and sending payments both require admin or owner. The server
            enforces this independently of what the interface shows.
          </Banner>
        </div>
      </Card>

      <Modal
        open={inviting}
        onClose={() => setInviting(false)}
        title="Add a user"
        subtitle="They can sign in immediately with the password you set."
        footer={
          <>
            <Button variant="ghost" onClick={() => setInviting(false)}>Cancel</Button>
            <Button variant="primary" onClick={invite} loading={busy}>Add user</Button>
          </>
        }
      >
        <div className="col gap-16">
          <Field label="Full name" required>
            <Input value={form.fullName} onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))} />
          </Field>
          <Field label="Email" required>
            <Input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          </Field>
          <Field label="Temporary password" required hint="At least 8 characters. Ask them to change it after signing in.">
            <Input type="password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} minLength={8} />
          </Field>
          <Field label="Role">
            <Select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
              <option value="viewer">Viewer</option>
              <option value="manager">Manager</option>
              <option value="admin">Admin</option>
              <option value="owner">Owner</option>
            </Select>
          </Field>
        </div>
      </Modal>
    </div>
  );
}

// ── tax constants ──────────────────────────────────────────────────────────

function TaxConstantsTab() {
  const { data, loading } = useAsync(() => Company.get(), []);
  if (loading || !data) return <LoadingBlock label="Loading tax constants…" />;

  const { constants, taxYear, states } = data;

  return (
    <div className="grid grid--sidebar">
      <div className="col gap-16">
        <Card title={`Federal constants · ${taxYear}`} subtitle="Refresh these each January from IRS Publication 15-T.">
          <div className="form-grid">
            <ReadOnly label="Social Security rate" value={percent(constants.fica.socialSecurityRate, 2)} />
            <ReadOnly label="Social Security wage base" value={money(constants.fica.socialSecurityWageBase)} />
            <ReadOnly label="Medicare rate" value={percent(constants.fica.medicareRate, 2)} />
            <ReadOnly label="Additional Medicare" value={`${percent(constants.fica.additionalMedicareRate, 1)} above ${money(constants.fica.additionalMedicareThreshold)}`} />
            <ReadOnly label="FUTA rate" value={percent(constants.futa.rate, 1)} />
            <ReadOnly label="FUTA wage base" value={money(constants.futa.wageBase)} />
          </div>

          <div style={{ marginTop: 16 }}>
            <Banner variant="warn">
              These are compiled into the tax engine rather than editable here on purpose — a
              typo in a wage base silently mis-withholds for everyone. Change them in{' '}
              <code>server/src/services/taxEngine.js</code>, where the unit tests cover them.
            </Banner>
          </div>
        </Card>

        <Card title="State coverage" subtitle={`${states.length} states configured`} pad={false}>
          <div className="table-wrap" style={{ maxHeight: 460 }}>
            <table className="table">
              <thead>
                <tr><th>State</th><th>Method</th><th className="right">Flat rate</th><th>SDI</th></tr>
              </thead>
              <tbody>
                {states.map((s) => (
                  <tr key={s.code}>
                    <td><strong>{s.code}</strong> <span className="dim small">{s.name}</span></td>
                    <td>
                      <Badge variant={s.type === 'none' ? 'neutral' : s.type === 'flat' ? 'info' : 'brand'}>
                        {s.type === 'none' ? 'No income tax' : s.type === 'flat' ? 'Flat rate' : 'Progressive'}
                      </Badge>
                    </td>
                    <td className="money dim">{s.rate ? percent(s.rate, 2) : '—'}</td>
                    <td>{s.hasSdi ? <Badge variant="warn">Yes</Badge> : <span className="dim">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card title="Adding a state">
        <p className="small muted" style={{ lineHeight: 1.65 }}>
          States are declared in the <code>STATE_TAX</code> map. Three shapes are supported:
        </p>
        <div className="col gap-10" style={{ marginTop: 12 }}>
          {[
            ['none', 'No state income tax. Nothing is withheld.'],
            ['flat', 'One rate applied to taxable wages, optionally after a per-allowance exemption.'],
            ['bracket', 'Progressive schedule keyed by filing status, applied to annualized wages.'],
          ].map(([type, text]) => (
            <div className="panel" key={type}>
              <code style={{ color: 'var(--cyan-hi)', fontSize: '0.8rem' }}>{type}</code>
              <div className="tiny dim" style={{ marginTop: 4 }}>{text}</div>
            </div>
          ))}
        </div>
        <p className="small muted" style={{ lineHeight: 1.65, marginTop: 14 }}>
          Local and municipal taxes are not modeled. If you employ people in a jurisdiction with
          city-level withholding, add it as a post-tax deduction until proper support is built.
        </p>
      </Card>
    </div>
  );
}

const ReadOnly = ({ label, value }) => (
  <div className="field">
    <label className="label">{label}</label>
    <div className="input mono" style={{ display: 'flex', alignItems: 'center', opacity: 0.75 }}>{value}</div>
  </div>
);
