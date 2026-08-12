import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  Badge, Banner, Button, Card, Empty, Field, Input, LoadingBlock, Modal, Money,
  PersonCell, Select, Steps, StatusBadge, Tabs, useToast,
} from '../components/UI.jsx';
import { CheckArt } from '../components/Visuals.jsx';
import { IconArrowRight, IconPlus, IconWallet } from '../components/Icons.jsx';
import { useAsync } from '../lib/useAsync.js';
import { Payroll } from '../lib/api.js';
import { formatDate, hours, money, moneyWhole, relative } from '../lib/format.js';
import { useCan } from '../lib/auth.jsx';

export default function PayrollPage() {
  const navigate = useNavigate();
  const canRun = useCan('manager');

  const [filter, setFilter] = useState('all');
  const [starting, setStarting] = useState(false);

  const { data, loading, reload } = useAsync(() => Payroll.runs({ status: filter }), [filter]);
  const runs = data?.runs ?? [];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-head__title">Payroll</h1>
          <p className="page-head__sub">
            Each run pulls approved hours for the period, computes withholding per employee,
            and — once approved — sends net pay out as ACH credits.
          </p>
        </div>
        {canRun && (
          <Button variant="primary" icon={IconPlus} onClick={() => setStarting(true)}>
            Start a pay run
          </Button>
        )}
      </div>

      <Card pad={false}>
        <div className="card__head">
          <Tabs
            tabs={[
              { value: 'all', label: 'All runs' },
              { value: 'draft', label: 'Draft' },
              { value: 'calculated', label: 'Calculated' },
              { value: 'approved', label: 'Approved' },
              { value: 'paid', label: 'Paid' },
            ]}
            value={filter}
            onChange={setFilter}
          />
        </div>

        {loading ? (
          <LoadingBlock label="Loading pay runs…" />
        ) : runs.length === 0 ? (
          <div className="empty">
            <CheckArt width={280} />
            <div className="empty__title" style={{ marginTop: 12 }}>No pay runs yet</div>
            <p className="empty__text">
              Start a run to calculate gross pay, withholding, and net pay for everyone with
              hours in the period.
            </p>
            {canRun && <Button variant="primary" icon={IconPlus} onClick={() => setStarting(true)}>Start a pay run</Button>}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table table--clickable">
              <thead>
                <tr>
                  <th>Pay period</th>
                  <th>Pay date</th>
                  <th className="right">People</th>
                  <th className="right">Gross</th>
                  <th className="right">Taxes</th>
                  <th className="right">Net paid</th>
                  <th className="right">Total cost</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} onClick={() => navigate(`/payroll/runs/${r.id}`)}>
                    <td>
                      <div style={{ fontWeight: 560 }}>
                        {formatDate(r.period_start, { month: 'short', day: 'numeric' })} – {formatDate(r.period_end)}
                      </div>
                      <div className="tiny dim">{r.pay_frequency}</div>
                    </td>
                    <td>
                      <div className="small">{formatDate(r.pay_date)}</div>
                      <div className="tiny dim">{relative(r.pay_date)}</div>
                    </td>
                    <td className="money">{r.employee_count}</td>
                    <td className="money">{money(r.total_gross_cents)}</td>
                    <td className="money dim">{money(r.total_ee_tax_cents + r.total_er_tax_cents)}</td>
                    <td className="money" style={{ fontWeight: 650 }}>{money(r.total_net_cents)}</td>
                    <td className="money dim">{money(r.total_cost_cents)}</td>
                    <td>
                      <div className="col gap-4" style={{ alignItems: 'flex-start' }}>
                        <StatusBadge status={r.status} live={r.status === 'funding'} />
                        {r.payment_count > 0 && (
                          <span className="tiny dim">{r.settled_count}/{r.payment_count} settled</span>
                        )}
                      </div>
                    </td>
                    <td className="right"><IconArrowRight size={14} className="dim" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <StartRunModal
        open={starting}
        onClose={() => setStarting(false)}
        onCreated={(runId) => { setStarting(false); reload(); navigate(`/payroll/runs/${runId}`); }}
      />
    </div>
  );
}

// ── new run wizard ─────────────────────────────────────────────────────────

function StartRunModal({ open, onClose, onCreated }) {
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [period, setPeriod] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [excluded, setExcluded] = useState(new Set());

  const { data: suggested } = useAsync(
    () => (open ? Payroll.nextPeriod() : Promise.resolve(null)),
    [open]
  );

  // Seed the form from the server's suggestion once it arrives.
  if (open && suggested && !period) {
    setPeriod({
      periodStart: suggested.periodStart,
      periodEnd: suggested.periodEnd,
      payDate: suggested.payDate,
    });
  }

  const close = () => {
    setStep(0);
    setPeriod(null);
    setPreview(null);
    setExcluded(new Set());
    onClose();
  };

  const runPreview = async () => {
    setBusy(true);
    try {
      const result = await Payroll.preview(period);
      setPreview(result);
      setStep(1);
    } catch (err) {
      toast.error('Could not preview this period', err.message);
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    setBusy(true);
    try {
      const included = preview.rows.filter((r) => !excluded.has(r.employeeId)).map((r) => r.employeeId);
      const result = await Payroll.createRun({
        ...period,
        employeeIds: included.length === preview.rows.length ? undefined : included,
      });
      toast.success('Pay run created', `${result.count} paychecks calculated. Review, then approve.`);
      onCreated(result.runId);
      close();
    } catch (err) {
      toast.error('Could not create the run', err.message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id) => setExcluded((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  if (!open) return null;

  const includedRows = preview?.rows.filter((r) => !excluded.has(r.employeeId)) ?? [];
  const totals = includedRows.reduce(
    (acc, r) => ({
      gross: acc.gross + r.grossCents,
      net: acc.net + r.netCents,
      tax: acc.tax + r.fedIncomeCents + r.socialSecurityCents + r.medicareCents +
        r.addlMedicareCents + r.stateIncomeCents + r.sdiCents,
      cost: acc.cost + r.employerCostCents,
      hrs: acc.hrs + r.hours.regular + r.hours.overtime + r.hours.doubletime,
    }),
    { gross: 0, net: 0, tax: 0, cost: 0, hrs: 0 }
  );

  return (
    <Modal
      open
      onClose={close}
      title="Start a pay run"
      size="wide"
      footer={
        step === 0 ? (
          <>
            <Button variant="ghost" onClick={close}>Cancel</Button>
            <Button variant="primary" onClick={runPreview} loading={busy} disabled={!period}>
              Preview this period
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setStep(0)}>Back</Button>
            <Button variant="primary" onClick={create} loading={busy} disabled={includedRows.length === 0}>
              Create run for {includedRows.length} {includedRows.length === 1 ? 'person' : 'people'}
            </Button>
          </>
        )
      }
    >
      <div className="col gap-20">
        <Steps steps={['Choose period', 'Review preview', 'Approve & pay']} current={step} />

        {step === 0 && (
          <>
            {!period ? (
              <LoadingBlock label="Working out your next period…" height={140} />
            ) : (
              <>
                <Banner variant="info">
                  Suggested from your pay frequency and the last closed period. Adjust if you need to.
                </Banner>

                <div className="form-grid">
                  <Field label="Period start" required>
                    <Input
                      type="date" value={period.periodStart}
                      onChange={(e) => setPeriod((p) => ({ ...p, periodStart: e.target.value }))}
                    />
                  </Field>
                  <Field label="Period end" required>
                    <Input
                      type="date" value={period.periodEnd}
                      onChange={(e) => setPeriod((p) => ({ ...p, periodEnd: e.target.value }))}
                    />
                  </Field>
                  <Field label="Pay date" required hint="When the money lands in employees' accounts.">
                    <Input
                      type="date" value={period.payDate}
                      onChange={(e) => setPeriod((p) => ({ ...p, payDate: e.target.value }))}
                    />
                  </Field>
                </div>
              </>
            )}
          </>
        )}

        {step === 1 && preview && (
          <>
            <div className="stat-grid">
              <SmallStat label="Gross pay" value={moneyWhole(totals.gross)} />
              <SmallStat label="Withholding" value={moneyWhole(totals.tax)} />
              <SmallStat label="Net to pay" value={moneyWhole(totals.net)} accent />
              <SmallStat label="Total cost" value={moneyWhole(totals.cost)} />
            </div>

            <div className="table-wrap" style={{ maxHeight: 380 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: 34 }} />
                    <th>Employee</th>
                    <th className="right">Reg</th>
                    <th className="right">OT</th>
                    <th className="right">Gross</th>
                    <th className="right">Taxes</th>
                    <th className="right">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => {
                    const tax = r.fedIncomeCents + r.socialSecurityCents + r.medicareCents +
                      r.addlMedicareCents + r.stateIncomeCents + r.sdiCents;
                    const off = excluded.has(r.employeeId);
                    return (
                      <tr key={r.employeeId} style={{ opacity: off ? 0.42 : 1 }}>
                        <td>
                          <input
                            type="checkbox"
                            checked={!off}
                            onChange={() => toggle(r.employeeId)}
                            aria-label={`Include ${r.name}`}
                          />
                        </td>
                        <td><PersonCell name={r.name} seed={r.avatarSeed} sub={r.department} size="xs" /></td>
                        <td className="money">{r.hours.regular.toFixed(1)}</td>
                        <td className="money" style={{ color: r.hours.overtime > 0 ? 'var(--warn-hi)' : undefined }}>
                          {r.hours.overtime > 0 ? r.hours.overtime.toFixed(1) : '—'}
                        </td>
                        <td className="money">{money(r.grossCents)}</td>
                        <td className="money dim">{money(tax)}</td>
                        <td className="money" style={{ fontWeight: 640 }}>{money(r.netCents)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {preview.rows.length === 0 && (
              <Banner variant="warn">
                Nobody has hours in this period. Log or approve time first, or pick a different range.
              </Banner>
            )}

            <p className="hint">
              {totals.hrs.toFixed(1)} hours across {includedRows.length} people. Nothing is
              final yet — you'll approve the run before any money moves.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

const SmallStat = ({ label, value, accent }) => (
  <div className="panel">
    <div className="eyebrow">{label}</div>
    <div
      className="num"
      style={{ fontSize: '1.2rem', fontWeight: 690, marginTop: 3, color: accent ? 'var(--ok-hi)' : undefined }}
    >
      {value}
    </div>
  </div>
);
