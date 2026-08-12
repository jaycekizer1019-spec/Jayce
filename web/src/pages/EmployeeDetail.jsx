import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import {
  Avatar, Badge, Banner, Button, Card, Checkbox, ConfirmModal, Empty, Field, Input,
  KV, LoadingBlock, Modal, Money, MoneyInput, Select, StatusBadge, Tabs, useToast,
} from '../components/UI.jsx';
import { BankGlyph } from '../components/Visuals.jsx';
import { RankedBars } from '../components/Charts.jsx';
import {
  IconArrowRight, IconBank, IconBriefcase, IconCheck, IconChevronLeft, IconEdit,
  IconFile, IconLink, IconLock, IconMail, IconPhone, IconPin, IconPlus, IconShield, IconTrash,
} from '../components/Icons.jsx';
import { useAsync } from '../lib/useAsync.js';
import { Banking, Employees } from '../lib/api.js';
import {
  FILING_LABELS, formatDate, hours, money, moneyWhole, titleCase,
} from '../lib/format.js';
import { useCan } from '../lib/auth.jsx';
import LinkBankModal from '../components/LinkBankModal.jsx';

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'tax', label: 'Tax & W-4' },
  { value: 'pay', label: 'Pay & deductions' },
  { value: 'banking', label: 'Direct deposit' },
  { value: 'history', label: 'Pay history' },
];

export default function EmployeeDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const canEdit = useCan('manager');
  const canAdmin = useCan('admin');

  const [tab, setTab] = useState('overview');
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { data, loading, reload } = useAsync(() => Employees.get(id), [id]);

  if (loading) return <div className="page"><LoadingBlock label="Loading profile…" height={400} /></div>;
  if (!data) return <div className="page"><Empty title="Employee not found" /></div>;

  const { employee, taxProfile, deductions, bankAccounts, manager, recentChecks, ytd } = data;

  const remove = async () => {
    setDeleting(true);
    try {
      const result = await Employees.remove(id);
      toast.success(result.archived ? 'Employee archived' : 'Employee removed', result.message);
      navigate('/employees');
    } catch (err) {
      toast.error('Could not remove employee', err.message);
      setDeleting(false);
    }
  };

  return (
    <div className="page">
      <Link to="/employees" className="btn btn--ghost btn--sm mb-16">
        <IconChevronLeft size={14} /> All employees
      </Link>

      {/* ── profile header ───────────────────────────────────────────── */}
      <Card className="mb-16" pad={false}>
        <div style={{
          padding: '26px 24px',
          background: 'linear-gradient(135deg, rgba(99,102,241,0.16), rgba(34,211,238,0.07))',
        }}>
          <div className="row gap-20 wrap">
            <Avatar name={employee.display_name} seed={employee.avatar_seed} size="xl" />

            <div className="grow" style={{ minWidth: 220 }}>
              <div className="row gap-10 wrap">
                <h1 style={{ fontSize: '1.5rem', letterSpacing: '-0.032em' }}>{employee.display_name}</h1>
                <StatusBadge status={employee.status} />
                <Badge variant={employee.worker_type === '1099' ? 'info' : 'neutral'}>
                  {employee.worker_type === '1099' ? '1099 contractor' : 'W-2 employee'}
                </Badge>
              </div>

              <div className="row gap-16 wrap muted small" style={{ marginTop: 8 }}>
                {employee.job_title && <span className="row gap-6"><IconBriefcase size={14} />{employee.job_title}</span>}
                {employee.department && <span className="row gap-6"><IconPin size={14} />{employee.department}</span>}
                {employee.email && <span className="row gap-6"><IconMail size={14} />{employee.email}</span>}
                {employee.phone && <span className="row gap-6"><IconPhone size={14} />{employee.phone}</span>}
              </div>

              <div className="row gap-16 wrap dim tiny" style={{ marginTop: 6 }}>
                <span>{employee.employee_number}</span>
                {employee.hired_on && <span>Hired {formatDate(employee.hired_on)}</span>}
                {manager && <span>Reports to {manager.first_name} {manager.last_name}</span>}
              </div>
            </div>

            <div className="col gap-8" style={{ alignItems: 'flex-end' }}>
              <div className="text-right">
                <div className="eyebrow">{employee.pay_type === 'salary' ? 'Annual salary' : 'Hourly rate'}</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 700, letterSpacing: '-0.03em' }}>
                  {money(employee.pay_rate_cents)}
                  <span className="dim" style={{ fontSize: '0.8rem', fontWeight: 500 }}>
                    {employee.pay_type === 'salary' ? '/yr' : '/hr'}
                  </span>
                </div>
              </div>
              {canEdit && (
                <div className="row gap-8">
                  <Button size="sm" icon={IconEdit} onClick={() => setEditing(true)}>Edit</Button>
                  {canAdmin && (
                    <Button size="sm" variant="ghost" icon={IconTrash} onClick={() => setConfirmDelete(true)} aria-label="Remove" />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* YTD strip */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(132px, 1fr))',
          borderTop: '1px solid var(--line)',
        }}>
          {[
            ['YTD gross', moneyWhole(ytd.gross)],
            ['YTD net', moneyWhole(ytd.net)],
            ['Federal withheld', moneyWhole(ytd.fedIncome)],
            ['FICA withheld', moneyWhole(ytd.socialSecurity + ytd.medicare + ytd.addlMedicare)],
            ['State withheld', moneyWhole(ytd.stateIncome + ytd.sdi)],
            ['Hours', hours(ytd.hours)],
          ].map(([label, value]) => (
            <div key={label} style={{ padding: '14px 18px', borderRight: '1px solid var(--line)' }}>
              <div className="eyebrow">{label}</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 660, marginTop: 3 }} className="num">{value}</div>
            </div>
          ))}
        </div>
      </Card>

      <div className="mb-16">
        <Tabs tabs={TABS} value={tab} onChange={setTab} variant="tabs--line" />
      </div>

      {tab === 'overview' && <OverviewTab employee={employee} taxProfile={taxProfile} bankAccounts={bankAccounts} ytd={ytd} onGo={setTab} />}
      {tab === 'tax' && <TaxTab employee={employee} taxProfile={taxProfile} canEdit={canEdit} onSaved={reload} />}
      {tab === 'pay' && <PayTab employee={employee} deductions={deductions} canEdit={canEdit} onChanged={reload} />}
      {tab === 'banking' && <BankingTab employee={employee} accounts={bankAccounts} canEdit={canAdmin} onChanged={reload} />}
      {tab === 'history' && <HistoryTab checks={recentChecks} />}

      <EditEmployeeModal
        open={editing}
        employee={employee}
        onClose={() => setEditing(false)}
        onSaved={() => { setEditing(false); reload(); toast.success('Profile updated'); }}
      />

      <ConfirmModal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        loading={deleting}
        title={`Remove ${employee.display_name}?`}
        message="If this person has paycheck history they'll be marked terminated instead of deleted, because payroll records have to be retained."
        confirmLabel="Remove employee"
      />
    </div>
  );
}

// ── overview ───────────────────────────────────────────────────────────────

function OverviewTab({ employee, taxProfile, bankAccounts, ytd, onGo }) {
  const verified = bankAccounts.filter((b) => b.status === 'verified');

  const withheld = [
    { label: 'Federal income tax', value: ytd.fedIncome },
    { label: 'Social Security', value: ytd.socialSecurity },
    { label: 'Medicare', value: ytd.medicare + ytd.addlMedicare },
    { label: 'State income tax', value: ytd.stateIncome },
    { label: 'Pre-tax deductions', value: ytd.pretax },
  ].filter((x) => x.value > 0);

  return (
    <div className="grid grid--sidebar">
      <div className="col gap-16">
        {!taxProfile?.ssn_last4 && (
          <Banner variant="warn">
            <strong>No W-4 on file.</strong> Withholding will use single-filer defaults until the
            tax profile is completed.{' '}
            <button className="btn btn--sm btn--ghost" onClick={() => onGo('tax')} style={{ height: 24 }}>
              Fill it in
            </button>
          </Banner>
        )}

        {verified.length === 0 && (
          <Banner variant="info">
            <strong>No direct deposit set up.</strong> This person will be paid by paper check.{' '}
            <button className="btn btn--sm btn--ghost" onClick={() => onGo('banking')} style={{ height: 24 }}>
              Link an account
            </button>
          </Banner>
        )}

        <Card title="Year-to-date withholding" subtitle="Across all processed pay runs">
          {withheld.length ? (
            <RankedBars data={withheld} />
          ) : (
            <Empty icon={IconFile} title="No pay history yet" text="Withholding shows up after the first processed run." />
          )}
        </Card>
      </div>

      <div className="col gap-16">
        <Card title="Employment">
          <KV k="Employee number" v={employee.employee_number ?? '—'} />
          <KV k="Status" v={<StatusBadge status={employee.status} />} />
          <KV k="Worker type" v={employee.worker_type === '1099' ? '1099 contractor' : 'W-2 employee'} />
          <KV k="Pay type" v={titleCase(employee.pay_type)} />
          <KV k="Standard hours" v={`${employee.standard_hours}/week`} />
          <KV k="Overtime" v={employee.exempt_from_ot ? 'Exempt' : 'Eligible'} />
          <KV k="Location" v={employee.location ?? '—'} />
          <KV k="Hired" v={formatDate(employee.hired_on)} />
        </Card>

        <Card title="Tax summary">
          <KV k="SSN" v={taxProfile?.ssn_last4 ? `••• •• ${taxProfile.ssn_last4}` : 'Not on file'} />
          <KV k="Filing status" v={taxProfile ? titleCase(taxProfile.filing_status) : '—'} />
          <KV k="Withholding state" v={taxProfile?.state_code ?? '—'} />
          <KV k="Dependent credits" v={money(taxProfile?.dependents_cents ?? 0)} />
          <KV k="Extra per period" v={money(taxProfile?.extra_withholding_cents ?? 0)} />
          <KV k="W-4 signed" v={formatDate(taxProfile?.w4_signed_on)} />
        </Card>

        <Card title="Address">
          <div className="small muted" style={{ lineHeight: 1.7 }}>
            {employee.address_line1 ? (
              <>
                {employee.address_line1}<br />
                {employee.address_line2 && <>{employee.address_line2}<br /></>}
                {[employee.city, employee.state, employee.postal_code].filter(Boolean).join(', ')}
              </>
            ) : 'No address on file.'}
          </div>
        </Card>
      </div>
    </div>
  );
}

// ── W-4 tax form ───────────────────────────────────────────────────────────

function TaxTab({ employee, taxProfile, canEdit, onSaved }) {
  const toast = useToast();
  const { data: meta } = useAsync(() => Employees.tax(employee.id), [employee.id]);
  const states = meta?.states ?? [];

  const [form, setForm] = useState(() => fromProfile(taxProfile));
  const [ssn, setSsn] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { setForm(fromProfile(taxProfile)); }, [taxProfile]);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const setInput = (key) => (e) => set(key)(e.target.value);

  const stateCfg = states.find((s) => s.code === form.stateCode);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await Employees.saveTax(employee.id, {
        ...form,
        ssn: ssn || undefined,
        stateAllowances: Number(form.stateAllowances) || 0,
      });
      setSsn('');
      toast.success('W-4 saved', 'Withholding will use these values on the next run.');
      onSaved();
    } catch (err) {
      toast.error('Could not save the W-4', err.message);
    } finally {
      setBusy(false);
    }
  };

  if (employee.worker_type === '1099') {
    return (
      <Card>
        <Empty
          icon={IconFile}
          title="Contractors have no withholding"
          text="1099 contractors are paid gross with no federal, state, or FICA withholding. They receive a Form 1099-NEC at year end rather than a W-2."
        />
      </Card>
    );
  }

  return (
    <form onSubmit={save} className="grid grid--sidebar">
      <div className="col gap-16">
        <Card
          title="Form W-4 — Employee's Withholding Certificate"
          subtitle="2020 or later revision. These values feed the IRS Publication 15-T percentage method."
        >
          <div className="col gap-20">
            <fieldset className="fieldset">
              <legend className="fieldset__legend">Step 1 · Personal information</legend>
              <div className="form-grid">
                <Field
                  label="Social Security number"
                  hint={taxProfile?.ssn_last4
                    ? `On file: ••• •• ${taxProfile.ssn_last4}. Enter a new number to replace it.`
                    : 'Only the last four digits are stored.'}
                >
                  <Input
                    value={ssn}
                    onChange={(e) => setSsn(e.target.value)}
                    placeholder="000-00-0000"
                    inputMode="numeric"
                    autoComplete="off"
                    disabled={!canEdit}
                  />
                </Field>

                <Field label="Filing status" required>
                  <Select value={form.filingStatus} onChange={setInput('filingStatus')} disabled={!canEdit}>
                    {Object.entries(FILING_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </Select>
                </Field>
              </div>
            </fieldset>

            <fieldset className="fieldset">
              <legend className="fieldset__legend">Step 2 · Multiple jobs</legend>
              <Checkbox
                checked={form.multipleJobs}
                onChange={set('multipleJobs')}
                label="This employee holds more than one job, or is married filing jointly with a working spouse"
                hint="Checking this uses the higher withholding tables (Step 2(c) on the form)."
              />
            </fieldset>

            <fieldset className="fieldset">
              <legend className="fieldset__legend">Step 3 · Dependents & credits</legend>
              <div className="form-grid">
                <Field
                  label="Total credit amount (annual)"
                  hint="$2,000 per qualifying child under 17, $500 per other dependent."
                >
                  <MoneyInput valueCents={form.dependentsCents} onChangeCents={set('dependentsCents')} disabled={!canEdit} />
                </Field>
                <div className="field" style={{ justifyContent: 'center' }}>
                  <div className="panel tiny dim">
                    Two children under 17 would be <strong className="mono">$4,000.00</strong> here.
                  </div>
                </div>
              </div>
            </fieldset>

            <fieldset className="fieldset">
              <legend className="fieldset__legend">Step 4 · Other adjustments</legend>
              <div className="form-grid">
                <Field label="(a) Other income — annual" hint="Interest, dividends, retirement income not from a job.">
                  <MoneyInput valueCents={form.otherIncomeCents} onChangeCents={set('otherIncomeCents')} disabled={!canEdit} />
                </Field>
                <Field label="(b) Deductions — annual" hint="Itemized deductions above the standard deduction.">
                  <MoneyInput valueCents={form.deductionsCents} onChangeCents={set('deductionsCents')} disabled={!canEdit} />
                </Field>
                <Field label="(c) Extra withholding — per pay period" hint="Added to every paycheck's federal withholding.">
                  <MoneyInput valueCents={form.extraWithholdingCents} onChangeCents={set('extraWithholdingCents')} disabled={!canEdit} />
                </Field>
                <Field label="W-4 signed on">
                  <Input type="date" value={form.w4SignedOn ?? ''} onChange={setInput('w4SignedOn')} disabled={!canEdit} />
                </Field>
              </div>
            </fieldset>
          </div>
        </Card>

        <Card title="State withholding" subtitle="Set the state whose rules apply to this employee.">
          <div className="form-grid">
            <Field label="Withholding state" required>
              <Select value={form.stateCode} onChange={setInput('stateCode')} disabled={!canEdit}>
                {states.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} — {s.name}{s.type === 'none' ? ' (no income tax)' : ''}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="State allowances" hint="Only some states use allowances.">
              <Input
                type="number" min="0" max="20"
                value={form.stateAllowances}
                onChange={setInput('stateAllowances')}
                disabled={!canEdit || stateCfg?.type === 'none'}
              />
            </Field>

            <Field label="Extra state withholding — per period">
              <MoneyInput
                valueCents={form.stateExtraCents}
                onChangeCents={set('stateExtraCents')}
                disabled={!canEdit || stateCfg?.type === 'none'}
              />
            </Field>
          </div>

          {stateCfg && (
            <div className="panel mt-16 tiny">
              <strong>{stateCfg.name}</strong>{' '}
              {stateCfg.type === 'none' && 'has no state income tax, so nothing is withheld.'}
              {stateCfg.type === 'flat' && `uses a flat ${(stateCfg.rate * 100).toFixed(2)}% rate on taxable wages.`}
              {stateCfg.type === 'bracket' && 'uses progressive brackets applied to annualized wages.'}
              {stateCfg.hasSdi && ' A state disability (SDI) contribution also applies.'}
            </div>
          )}
        </Card>
      </div>

      <div className="col gap-16">
        <Card title="Exemptions">
          <div className="col gap-14">
            <Checkbox
              checked={form.exemptFederal}
              onChange={set('exemptFederal')}
              label="Exempt from federal income tax withholding"
              hint="Only valid when the employee certifies they had no tax liability last year and expect none this year. FICA still applies."
            />
            <Checkbox
              checked={form.exemptState}
              onChange={set('exemptState')}
              label="Exempt from state income tax withholding"
            />
          </div>

          {(form.exemptFederal || form.exemptState) && (
            <div style={{ marginTop: 14 }}>
              <Banner variant="warn">
                Exempt status must be re-certified by the employee each year, typically by February 15.
              </Banner>
            </div>
          )}
        </Card>

        <Card title="What this affects">
          <div className="col gap-10 small muted" style={{ lineHeight: 1.6 }}>
            <div className="row gap-8" style={{ alignItems: 'flex-start' }}><IconShield size={15} style={{ flexShrink: 0, marginTop: 3, color: 'var(--cyan-hi)' }} />
              <span>Federal withholding uses the annualized percentage method with the filing-status schedule.</span>
            </div>
            <div className="row gap-8" style={{ alignItems: 'flex-start' }}><IconShield size={15} style={{ flexShrink: 0, marginTop: 3, color: 'var(--cyan-hi)' }} />
              <span>Social Security stops at the annual wage base; Medicare has no cap and adds 0.9% above $200k.</span>
            </div>
            <div className="row gap-8" style={{ alignItems: 'flex-start' }}><IconShield size={15} style={{ flexShrink: 0, marginTop: 3, color: 'var(--cyan-hi)' }} />
              <span>Pre-tax deductions reduce taxable wages before any of this is computed.</span>
            </div>
          </div>
        </Card>

        {canEdit && (
          <Button type="submit" variant="primary" size="lg" loading={busy} className="btn--block">
            Save W-4
          </Button>
        )}
      </div>
    </form>
  );
}

function fromProfile(p) {
  return {
    filingStatus: p?.filing_status ?? 'single',
    multipleJobs: Boolean(p?.multiple_jobs),
    dependentsCents: p?.dependents_cents ?? 0,
    otherIncomeCents: p?.other_income_cents ?? 0,
    deductionsCents: p?.deductions_cents ?? 0,
    extraWithholdingCents: p?.extra_withholding_cents ?? 0,
    stateCode: p?.state_code ?? 'TX',
    stateAllowances: p?.state_allowances ?? 0,
    stateExtraCents: p?.state_extra_cents ?? 0,
    exemptFederal: Boolean(p?.exempt_federal),
    exemptState: Boolean(p?.exempt_state),
    w4SignedOn: p?.w4_signed_on ?? '',
  };
}

// ── pay & deductions ───────────────────────────────────────────────────────

function PayTab({ employee, deductions, canEdit, onChanged }) {
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ label: '', kind: 'pretax', calc: 'fixed', amountCents: 0, percent: 0 });
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setBusy(true);
    try {
      await Employees.addDeduction(employee.id, { ...form, percent: Number(form.percent) });
      setAdding(false);
      setForm({ label: '', kind: 'pretax', calc: 'fixed', amountCents: 0, percent: 0 });
      toast.success('Deduction added');
      onChanged();
    } catch (err) {
      toast.error('Could not add deduction', err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (dId) => {
    try {
      await Employees.removeDeduction(employee.id, dId);
      toast.success('Deduction removed');
      onChanged();
    } catch (err) {
      toast.error('Could not remove deduction', err.message);
    }
  };

  const KIND_LABEL = { pretax: 'Pre-tax', posttax: 'Post-tax', employer_match: 'Employer contribution' };
  const KIND_TONE = { pretax: 'brand', posttax: 'info', employer_match: 'ok' };

  return (
    <div className="grid grid--sidebar">
      <Card
        title="Recurring deductions & contributions"
        subtitle="Applied to every pay run automatically"
        actions={canEdit && <Button size="sm" icon={IconPlus} onClick={() => setAdding(true)}>Add</Button>}
        pad={false}
      >
        {deductions.length === 0 ? (
          <Empty
            icon={IconFile}
            title="No deductions set up"
            text="Add a 401(k) contribution, health premium, or garnishment and it will apply to every future paycheck."
            action={canEdit ? <Button size="sm" icon={IconPlus} onClick={() => setAdding(true)}>Add deduction</Button> : null}
          />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Label</th><th>Type</th><th>Basis</th><th className="right">Amount</th>
                {canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {deductions.map((d) => (
                <tr key={d.id}>
                  <td style={{ fontWeight: 560 }}>{d.label}</td>
                  <td><Badge variant={KIND_TONE[d.kind]}>{KIND_LABEL[d.kind]}</Badge></td>
                  <td className="small muted">{d.calc === 'percent_gross' ? 'Percent of gross' : 'Fixed per period'}</td>
                  <td className="money">{d.calc === 'percent_gross' ? `${d.percent}%` : money(d.amount_cents)}</td>
                  {canEdit && (
                    <td className="right">
                      <button className="btn btn--ghost btn--icon btn--sm" onClick={() => remove(d.id)} aria-label="Remove">
                        <IconTrash size={14} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Compensation">
        <KV k="Pay type" v={titleCase(employee.pay_type)} />
        <KV
          k={employee.pay_type === 'salary' ? 'Annual salary' : 'Hourly rate'}
          v={<Money cents={employee.pay_rate_cents} bold />}
        />
        <KV k="Standard hours" v={`${employee.standard_hours}/week`} />
        <KV
          k="Per biweekly period"
          v={<Money cents={employee.pay_type === 'salary'
            ? Math.round(employee.pay_rate_cents / 26)
            : Math.round(employee.pay_rate_cents * employee.standard_hours * 2)} />}
        />
        <KV k="Overtime" v={employee.exempt_from_ot ? 'Exempt' : `1.5× above 40h/week`} />

        <div className="panel mt-16 tiny dim">
          Pre-tax deductions lower taxable wages before withholding. Post-tax deductions come out
          of net pay. Employer contributions add to your cost but never reduce the employee's check.
        </div>
      </Card>

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add a deduction"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
            <Button variant="primary" onClick={add} loading={busy} disabled={!form.label.trim()}>Add</Button>
          </>
        }
      >
        <div className="col gap-16">
          <Field label="Label" required>
            <Input
              value={form.label}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              placeholder="401(k), Health premium, Union dues…"
            />
          </Field>

          <div className="form-grid--2" style={{ display: 'grid', gap: 16 }}>
            <Field label="Type">
              <Select value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}>
                <option value="pretax">Pre-tax (reduces taxable wages)</option>
                <option value="posttax">Post-tax (out of net pay)</option>
                <option value="employer_match">Employer contribution</option>
              </Select>
            </Field>

            <Field label="Basis">
              <Select value={form.calc} onChange={(e) => setForm((f) => ({ ...f, calc: e.target.value }))}>
                <option value="fixed">Fixed amount per period</option>
                <option value="percent_gross">Percent of gross</option>
              </Select>
            </Field>
          </div>

          {form.calc === 'fixed' ? (
            <Field label="Amount per pay period">
              <MoneyInput valueCents={form.amountCents} onChangeCents={(c) => setForm((f) => ({ ...f, amountCents: c }))} />
            </Field>
          ) : (
            <Field label="Percent of gross">
              <Input
                type="number" min="0" max="100" step="0.5"
                value={form.percent}
                onChange={(e) => setForm((f) => ({ ...f, percent: e.target.value }))}
              />
            </Field>
          )}
        </div>
      </Modal>
    </div>
  );
}

// ── direct deposit ─────────────────────────────────────────────────────────

function BankingTab({ employee, accounts, canEdit, onChanged }) {
  const toast = useToast();
  const [linking, setLinking] = useState(false);

  const remove = async (accountId) => {
    try {
      await Banking.removeAccount(accountId);
      toast.success('Account removed');
      onChanged();
    } catch (err) {
      toast.error('Could not remove account', err.message);
    }
  };

  return (
    <div className="grid grid--sidebar">
      <Card
        title="Direct deposit accounts"
        subtitle="Where this person's net pay is sent"
        actions={canEdit && <Button size="sm" variant="primary" icon={IconLink} onClick={() => setLinking(true)}>Link account</Button>}
        pad={false}
      >
        {accounts.length === 0 ? (
          <Empty
            icon={IconBank}
            title="No deposit account"
            text="Without a verified account, this employee is paid by paper check on every run."
            action={canEdit ? <Button variant="primary" icon={IconLink} onClick={() => setLinking(true)}>Link a bank account</Button> : null}
          />
        ) : (
          <div style={{ padding: 12 }}>
            {accounts.map((a) => (
              <div className="list-row" key={a.id}>
                <BankGlyph />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row gap-8">
                    <span style={{ fontWeight: 570 }}>{a.institution_name}</span>
                    <Badge variant={a.status === 'verified' ? 'ok' : 'warn'} dot>{titleCase(a.status)}</Badge>
                  </div>
                  <div className="tiny dim">
                    {titleCase(a.account_type)} ••{a.account_last4} · routing ••{a.routing_last4}
                    {a.split_type !== 'remainder' && ` · ${a.split_type === 'percent' ? `${a.split_value}%` : money(a.split_value * 100)}`}
                  </div>
                </div>
                {canEdit && (
                  <button className="btn btn--ghost btn--icon btn--sm" onClick={() => remove(a.id)} aria-label="Remove">
                    <IconTrash size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="How payment routing works">
        <div className="col gap-12 small muted" style={{ lineHeight: 1.65 }}>
          <p>
            When a pay run is disbursed, each employee's net pay becomes one ACH credit
            originated from your funding account.
          </p>
          <p>
            An employee with no <strong>verified</strong> account is flagged for a paper check
            instead — the run still completes, and the pre-flight check tells you exactly who
            that affects.
          </p>
          <p>
            Only the last four digits of the account and routing numbers are ever stored. Full
            numbers stay with the bank provider behind an opaque token.
          </p>
        </div>
      </Card>

      <LinkBankModal
        open={linking}
        onClose={() => setLinking(false)}
        target="employee"
        employeeId={employee.id}
        employeeName={employee.display_name}
        onLinked={() => { setLinking(false); onChanged(); toast.success('Account linked', 'Direct deposit is ready for the next run.'); }}
      />
    </div>
  );
}

// ── pay history ────────────────────────────────────────────────────────────

function HistoryTab({ checks }) {
  if (checks.length === 0) {
    return (
      <Card>
        <Empty icon={IconFile} title="No paychecks yet" text="Once this employee is included in a processed pay run, their pay stubs appear here." />
      </Card>
    );
  }

  return (
    <Card title="Pay history" subtitle={`${checks.length} most recent paychecks`} pad={false}>
      <div className="table-wrap">
        <table className="table table--clickable">
          <thead>
            <tr>
              <th>Pay date</th><th>Period</th><th className="right">Hours</th>
              <th className="right">Gross</th><th className="right">Taxes</th>
              <th className="right">Deductions</th><th className="right">Net</th><th />
            </tr>
          </thead>
          <tbody>
            {checks.map((c) => {
              const taxes = c.fed_income_cents + c.social_security_cents + c.medicare_cents
                + c.addl_medicare_cents + c.state_income_cents + c.sdi_cents;
              return (
                <tr key={c.id} onClick={() => window.location.assign(`/paystubs/${c.id}`)}>
                  <td style={{ fontWeight: 560 }}>{formatDate(c.pay_date)}</td>
                  <td className="small muted">
                    {formatDate(c.period_start, { month: 'short', day: 'numeric' })} – {formatDate(c.period_end, { month: 'short', day: 'numeric' })}
                  </td>
                  <td className="money">{(c.regular_hours + c.overtime_hours + c.doubletime_hours).toFixed(1)}</td>
                  <td className="money">{money(c.gross_cents)}</td>
                  <td className="money neg">−{money(taxes)}</td>
                  <td className="money neg">−{money(c.pretax_cents + c.posttax_cents)}</td>
                  <td className="money" style={{ fontWeight: 660 }}>{money(c.net_cents)}</td>
                  <td className="right"><IconArrowRight size={14} className="dim" /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ── edit modal ─────────────────────────────────────────────────────────────

function EditEmployeeModal({ open, employee, onClose, onSaved }) {
  const toast = useToast();
  const { data: meta } = useAsync(() => Employees.meta(), []);
  const [form, setForm] = useState(() => toForm(employee));
  const [busy, setBusy] = useState(false);

  useEffect(() => { setForm(toForm(employee)); }, [employee]);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const setInput = (key) => (e) => set(key)(e.target.value);

  const save = async () => {
    setBusy(true);
    try {
      await Employees.update(employee.id, {
        ...form,
        payRateCents: Number(form.payRateCents),
        standardHours: Number(form.standardHours),
      });
      onSaved();
    } catch (err) {
      toast.error('Could not save', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit ${employee.display_name}`}
      size="wide"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>Save changes</Button>
        </>
      }
    >
      <div className="col gap-20">
        <div className="form-grid">
          <Field label="First name"><Input value={form.firstName} onChange={setInput('firstName')} /></Field>
          <Field label="Last name"><Input value={form.lastName} onChange={setInput('lastName')} /></Field>
          <Field label="Preferred name"><Input value={form.preferredName} onChange={setInput('preferredName')} /></Field>
          <Field label="Email"><Input type="email" value={form.email} onChange={setInput('email')} /></Field>
          <Field label="Phone"><Input value={form.phone} onChange={setInput('phone')} /></Field>
          <Field label="Job title"><Input value={form.jobTitle} onChange={setInput('jobTitle')} /></Field>
          <Field label="Department"><Input value={form.department} onChange={setInput('department')} /></Field>
          <Field label="Location"><Input value={form.location} onChange={setInput('location')} /></Field>

          <Field label="Status">
            <Select value={form.status} onChange={setInput('status')}>
              <option value="active">Active</option>
              <option value="onboarding">Onboarding</option>
              <option value="leave">On leave</option>
              <option value="terminated">Terminated</option>
            </Select>
          </Field>

          <Field label="Pay type">
            <Select value={form.payType} onChange={setInput('payType')}>
              <option value="hourly">Hourly</option>
              <option value="salary">Salary</option>
            </Select>
          </Field>

          <Field label={form.payType === 'salary' ? 'Annual salary' : 'Hourly rate'}>
            <MoneyInput valueCents={form.payRateCents} onChangeCents={set('payRateCents')} />
          </Field>

          <Field label="Standard hours / week">
            <Input type="number" min="0" max="168" step="0.5" value={form.standardHours} onChange={setInput('standardHours')} />
          </Field>

          <Field label="Street" className="span-2"><Input value={form.addressLine1} onChange={setInput('addressLine1')} /></Field>
          <Field label="City"><Input value={form.city} onChange={setInput('city')} /></Field>
          <Field label="State">
            <Select value={form.state ?? ''} onChange={setInput('state')}>
              <option value="">—</option>
              {(meta?.states ?? []).map((s) => <option key={s.code} value={s.code}>{s.code} — {s.name}</option>)}
            </Select>
          </Field>
          <Field label="ZIP"><Input value={form.postalCode} onChange={setInput('postalCode')} /></Field>
        </div>

        <Checkbox checked={form.exemptFromOt} onChange={set('exemptFromOt')} label="Exempt from overtime" />
      </div>
    </Modal>
  );
}

function toForm(e) {
  return {
    firstName: e.first_name ?? '', lastName: e.last_name ?? '', preferredName: e.preferred_name ?? '',
    email: e.email ?? '', phone: e.phone ?? '', jobTitle: e.job_title ?? '',
    department: e.department ?? '', location: e.location ?? '', status: e.status,
    payType: e.pay_type, payRateCents: e.pay_rate_cents, standardHours: e.standard_hours,
    exemptFromOt: Boolean(e.exempt_from_ot), addressLine1: e.address_line1 ?? '',
    city: e.city ?? '', state: e.state ?? '', postalCode: e.postal_code ?? '',
  };
}
