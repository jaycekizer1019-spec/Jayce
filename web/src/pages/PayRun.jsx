import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import {
  Badge, Banner, Button, Card, ConfirmModal, Empty, KV, LoadingBlock, Modal, Money,
  PersonCell, Steps, StatusBadge, Tabs, useToast,
} from '../components/UI.jsx';
import { BankGlyph, ProgressRing } from '../components/Visuals.jsx';
import { Donut } from '../components/Charts.jsx';
import {
  IconArrowRight, IconBank, IconCheck, IconChevronLeft, IconFile, IconPrint,
  IconRefresh, IconSend, IconShield, IconTrash, IconX,
} from '../components/Icons.jsx';
import { useAsync } from '../lib/useAsync.js';
import { Banking, Payroll } from '../lib/api.js';
import { formatDate, formatDateTime, hours, money, moneyWhole, titleCase } from '../lib/format.js';
import { useCan } from '../lib/auth.jsx';

const STAGE = { draft: 0, calculated: 1, approved: 2, funding: 3, paid: 4, failed: 3, cancelled: 0 };

export default function PayRunPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const canApprove = useCan('admin');
  const canEdit = useCan('manager');

  const [tab, setTab] = useState('checks');
  const [busy, setBusy] = useState(false);
  const [disbursing, setDisbursing] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const { data, loading, reload } = useAsync(() => Payroll.run(id), [id]);

  if (loading) return <div className="page"><LoadingBlock label="Loading pay run…" height={400} /></div>;
  if (!data) return <div className="page"><Empty title="Pay run not found" /></div>;

  const { run, paychecks, payments, funding } = data;

  const totals = paychecks.reduce(
    (acc, p) => {
      acc.eeTax += p.fed_income_cents + p.social_security_cents + p.medicare_cents +
        p.addl_medicare_cents + p.state_income_cents + p.sdi_cents;
      acc.erTax += p.er_social_security_cents + p.er_medicare_cents + p.er_futa_cents + p.er_suta_cents;
      acc.deductions += p.pretax_cents + p.posttax_cents;
      acc.hours += p.regular_hours + p.overtime_hours + p.doubletime_hours;
      acc.ot += p.overtime_hours;
      return acc;
    },
    { eeTax: 0, erTax: 0, deductions: 0, hours: 0, ot: 0 }
  );

  const act = async (fn, successTitle, successMsg) => {
    setBusy(true);
    try {
      await fn();
      toast.success(successTitle, successMsg);
      reload();
    } catch (err) {
      toast.error('That did not work', err.message);
    } finally {
      setBusy(false);
    }
  };

  const settled = payments.filter((p) => p.status === 'settled').length;

  return (
    <div className="page">
      <Link to="/payroll" className="btn btn--ghost btn--sm mb-16">
        <IconChevronLeft size={14} /> All pay runs
      </Link>

      {/* header */}
      <Card className="mb-16" pad={false}>
        <div style={{ padding: '24px', background: 'linear-gradient(135deg, rgba(99,102,241,0.16), rgba(34,211,238,0.06))' }}>
          <div className="row-between wrap" style={{ gap: 20 }}>
            <div>
              <div className="row gap-10 wrap">
                <h1 style={{ fontSize: '1.4rem', letterSpacing: '-0.03em' }}>
                  {formatDate(run.period_start)} – {formatDate(run.period_end)}
                </h1>
                <StatusBadge status={run.status} live={run.status === 'funding'} />
              </div>
              <div className="muted small" style={{ marginTop: 6 }}>
                Pays {formatDate(run.pay_date)} · {paychecks.length} {paychecks.length === 1 ? 'person' : 'people'} · {hours(totals.hours)} logged
                {run.approved_at && ` · approved ${formatDateTime(run.approved_at)}`}
              </div>
            </div>

            <div className="row gap-8 wrap">
              {run.status === 'calculated' && canEdit && (
                <Button
                  icon={IconRefresh}
                  loading={busy}
                  onClick={() => act(() => Payroll.calculate(run.id), 'Recalculated', 'Paychecks were rebuilt from current timesheet data.')}
                >
                  Recalculate
                </Button>
              )}

              {run.status === 'calculated' && canApprove && (
                <Button
                  variant="ok"
                  icon={IconCheck}
                  loading={busy}
                  onClick={() => act(() => Payroll.approve(run.id), 'Pay run approved', 'Timesheets for this period are now locked.')}
                >
                  Approve run
                </Button>
              )}

              {run.status === 'approved' && canApprove && (
                <Button variant="primary" icon={IconSend} onClick={() => setDisbursing(true)}>
                  Fund & send payments
                </Button>
              )}

              {['draft', 'calculated', 'approved'].includes(run.status) && canApprove && (
                <Button variant="ghost" icon={IconX} onClick={() => setConfirmCancel(true)}>Cancel</Button>
              )}
            </div>
          </div>

          <div style={{ marginTop: 20, maxWidth: 720 }}>
            <Steps
              steps={['Calculated', 'Approved', 'Funding', 'Paid']}
              current={Math.max(0, (STAGE[run.status] ?? 0) - 1)}
            />
          </div>
        </div>

        {/* totals strip */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', borderTop: '1px solid var(--line)' }}>
          {[
            ['Gross pay', moneyWhole(run.total_gross_cents), null],
            ['Employee taxes', moneyWhole(totals.eeTax), 'neg'],
            ['Deductions', moneyWhole(totals.deductions), 'neg'],
            ['Net paid', moneyWhole(run.total_net_cents), 'pos'],
            ['Employer taxes', moneyWhole(totals.erTax), null],
            ['Total cost', moneyWhole(run.total_cost_cents), null],
          ].map(([label, value, cls]) => (
            <div key={label} style={{ padding: '15px 18px', borderRight: '1px solid var(--line)' }}>
              <div className="eyebrow">{label}</div>
              <div className={`num ${cls ?? ''}`} style={{ fontSize: '1.1rem', fontWeight: 670, marginTop: 3 }}>{value}</div>
            </div>
          ))}
        </div>
      </Card>

      {run.status === 'failed' && (
        <div className="mb-16">
          <Banner variant="bad">
            <strong>Some payments in this run failed or were returned.</strong> Check the Payments
            tab for the specific return reason on each one, then re-issue those employees manually.
          </Banner>
        </div>
      )}

      <div className="mb-16">
        <Tabs
          tabs={[
            { value: 'checks', label: `Paychecks (${paychecks.length})` },
            { value: 'payments', label: `Payments (${payments.length})` },
            { value: 'taxes', label: 'Tax liability' },
          ]}
          value={tab}
          onChange={setTab}
          variant="tabs--line"
        />
      </div>

      {tab === 'checks' && (
        <Card pad={false}>
          <div className="table-wrap">
            <table className="table table--clickable">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th className="right">Reg</th>
                  <th className="right">OT</th>
                  <th className="right">Gross</th>
                  <th className="right">Pre-tax</th>
                  <th className="right">Federal</th>
                  <th className="right">FICA</th>
                  <th className="right">State</th>
                  <th className="right">Net</th>
                  <th>Method</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {paychecks.map((p) => (
                  <tr key={p.id} onClick={() => navigate(`/paystubs/${p.id}`)}>
                    <td>
                      <PersonCell name={p.display_name} seed={p.avatar_seed} sub={p.job_title} size="xs" />
                    </td>
                    <td className="money">{p.regular_hours.toFixed(1)}</td>
                    <td className="money" style={{ color: p.overtime_hours > 0 ? 'var(--warn-hi)' : undefined }}>
                      {p.overtime_hours > 0 ? p.overtime_hours.toFixed(1) : '—'}
                    </td>
                    <td className="money">{money(p.gross_cents)}</td>
                    <td className="money dim">{p.pretax_cents ? `−${money(p.pretax_cents)}` : '—'}</td>
                    <td className="money dim">{money(p.fed_income_cents)}</td>
                    <td className="money dim">{money(p.social_security_cents + p.medicare_cents + p.addl_medicare_cents)}</td>
                    <td className="money dim">{money(p.state_income_cents + p.sdi_cents)}</td>
                    <td className="money" style={{ fontWeight: 660 }}>{money(p.net_cents)}</td>
                    <td>
                      {p.payment_status
                        ? <StatusBadge status={p.payment_status} live={['submitted', 'in_transit'].includes(p.payment_status)} />
                        : <Badge variant={p.payment_method === 'direct_deposit' ? 'info' : 'neutral'}>
                            {p.payment_method === 'direct_deposit' ? 'Direct deposit' : 'Paper check'}
                          </Badge>}
                    </td>
                    <td className="right"><IconArrowRight size={14} className="dim" /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Totals</td>
                  <td className="money">{paychecks.reduce((s, p) => s + p.regular_hours, 0).toFixed(1)}</td>
                  <td className="money">{totals.ot.toFixed(1)}</td>
                  <td className="money">{money(run.total_gross_cents)}</td>
                  <td className="money">−{money(paychecks.reduce((s, p) => s + p.pretax_cents, 0))}</td>
                  <td className="money">{money(paychecks.reduce((s, p) => s + p.fed_income_cents, 0))}</td>
                  <td className="money">{money(paychecks.reduce((s, p) => s + p.social_security_cents + p.medicare_cents + p.addl_medicare_cents, 0))}</td>
                  <td className="money">{money(paychecks.reduce((s, p) => s + p.state_income_cents + p.sdi_cents, 0))}</td>
                  <td className="money">{money(run.total_net_cents)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}

      {tab === 'payments' && (
        <PaymentsTab
          payments={payments}
          funding={funding}
          run={run}
          settled={settled}
          onSync={() => act(() => Banking.sync(), 'Payment status refreshed')}
          busy={busy}
        />
      )}

      {tab === 'taxes' && <TaxTab paychecks={paychecks} totals={totals} run={run} />}

      <DisburseModal
        open={disbursing}
        runId={run.id}
        onClose={() => setDisbursing(false)}
        onDone={() => { setDisbursing(false); reload(); }}
      />

      <ConfirmModal
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        onConfirm={() => act(() => Payroll.cancel(run.id), 'Pay run cancelled').then(() => setConfirmCancel(false))}
        loading={busy}
        title="Cancel this pay run?"
        message="The calculated paychecks are discarded and the timesheets for this period are unlocked so you can edit them."
        confirmLabel="Cancel run"
      />
    </div>
  );
}

// ── payments ───────────────────────────────────────────────────────────────

function PaymentsTab({ payments, funding, run, settled, onSync, busy }) {
  if (payments.length === 0) {
    return (
      <Card>
        <Empty
          icon={IconBank}
          title="No payments submitted yet"
          text="Approve the run, then fund it to send ACH credits to your team."
        />
      </Card>
    );
  }

  const inFlight = payments.filter((p) => ['queued', 'submitted', 'in_transit'].includes(p.status));
  const failed = payments.filter((p) => ['returned', 'failed'].includes(p.status));

  return (
    <div className="grid grid--sidebar">
      <Card
        title="ACH batch"
        subtitle={`${settled} of ${payments.length} settled`}
        actions={inFlight.length > 0 && <Button size="sm" icon={IconRefresh} loading={busy} onClick={onSync}>Refresh status</Button>}
        pad={false}
      >
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Employee</th><th>Destination</th><th>Method</th>
                <th className="right">Amount</th><th>Trace</th><th>Effective</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td><PersonCell name={`${p.preferred_name || p.first_name} ${p.last_name}`} size="xs" /></td>
                  <td className="small muted">
                    {p.institution_name ? `${p.institution_name} ••${p.account_last4}` : '—'}
                  </td>
                  <td><Badge variant={p.method === 'ach' ? 'info' : 'neutral'}>{p.method === 'ach' ? 'ACH' : titleCase(p.method)}</Badge></td>
                  <td className="money" style={{ fontWeight: 620 }}>{money(p.amount_cents)}</td>
                  <td className="mono tiny dim">{p.trace_number ?? '—'}</td>
                  <td className="small muted">{formatDate(p.effective_date)}</td>
                  <td>
                    <StatusBadge status={p.status} live={['submitted', 'in_transit'].includes(p.status)} />
                    {p.failure_reason && <div className="tiny neg" style={{ marginTop: 3 }}>{p.failure_reason}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="col gap-16">
        <Card title="Settlement">
          <div className="center mb-16">
            <ProgressRing
              value={settled}
              max={payments.length}
              label={`${Math.round((settled / payments.length) * 100)}%`}
              sublabel="settled"
              color={failed.length ? '#fb7185' : settled === payments.length ? '#34d399' : '#22d3ee'}
            />
          </div>
          <KV k="Total sent" v={<Money cents={payments.reduce((s, p) => s + p.amount_cents, 0)} bold />} />
          <KV k="Settled" v={`${settled}`} />
          <KV k="In flight" v={`${inFlight.length}`} />
          <KV k="Returned / failed" v={<span className={failed.length ? 'neg' : ''}>{failed.length}</span>} />
        </Card>

        {funding && (
          <Card title="Funded from">
            <div className="row gap-12 mb-16">
              <BankGlyph size={38} />
              <div>
                <div style={{ fontWeight: 590 }}>{funding.nickname ?? funding.institution_name}</div>
                <div className="tiny dim">
                  {titleCase(funding.account_type)} ••{funding.account_last4} · routing ••{funding.routing_last4}
                </div>
              </div>
            </div>
            <KV k="Balance remaining" v={<Money cents={funding.balance_cents} />} />
            <KV k="Submitted" v={formatDateTime(run.submitted_at)} />
          </Card>
        )}
      </div>
    </div>
  );
}

// ── tax liability ──────────────────────────────────────────────────────────

function TaxTab({ paychecks, totals, run }) {
  const fed = paychecks.reduce((s, p) => s + p.fed_income_cents, 0);
  const ss = paychecks.reduce((s, p) => s + p.social_security_cents + p.er_social_security_cents, 0);
  const med = paychecks.reduce((s, p) => s + p.medicare_cents + p.er_medicare_cents + p.addl_medicare_cents, 0);
  const futa = paychecks.reduce((s, p) => s + p.er_futa_cents, 0);
  const suta = paychecks.reduce((s, p) => s + p.er_suta_cents, 0);
  const state = paychecks.reduce((s, p) => s + p.state_income_cents, 0);
  const sdi = paychecks.reduce((s, p) => s + p.sdi_cents, 0);

  const form941 = fed + ss + med;

  return (
    <div className="grid grid--sidebar">
      <Card title="What you owe from this run" subtitle="Employee withholding plus the employer's share">
        <table className="table">
          <thead>
            <tr><th>Tax</th><th>Agency / form</th><th className="right">Employee</th><th className="right">Employer</th><th className="right">Total</th></tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ fontWeight: 560 }}>Federal income tax</td>
              <td className="small dim">IRS · Form 941</td>
              <td className="money">{money(fed)}</td>
              <td className="money dim">—</td>
              <td className="money">{money(fed)}</td>
            </tr>
            <tr>
              <td style={{ fontWeight: 560 }}>Social Security</td>
              <td className="small dim">IRS · Form 941</td>
              <td className="money">{money(paychecks.reduce((s, p) => s + p.social_security_cents, 0))}</td>
              <td className="money">{money(paychecks.reduce((s, p) => s + p.er_social_security_cents, 0))}</td>
              <td className="money">{money(ss)}</td>
            </tr>
            <tr>
              <td style={{ fontWeight: 560 }}>Medicare</td>
              <td className="small dim">IRS · Form 941</td>
              <td className="money">{money(paychecks.reduce((s, p) => s + p.medicare_cents + p.addl_medicare_cents, 0))}</td>
              <td className="money">{money(paychecks.reduce((s, p) => s + p.er_medicare_cents, 0))}</td>
              <td className="money">{money(med)}</td>
            </tr>
            <tr>
              <td style={{ fontWeight: 560 }}>FUTA</td>
              <td className="small dim">IRS · Form 940</td>
              <td className="money dim">—</td>
              <td className="money">{money(futa)}</td>
              <td className="money">{money(futa)}</td>
            </tr>
            <tr>
              <td style={{ fontWeight: 560 }}>SUTA</td>
              <td className="small dim">State unemployment</td>
              <td className="money dim">—</td>
              <td className="money">{money(suta)}</td>
              <td className="money">{money(suta)}</td>
            </tr>
            <tr>
              <td style={{ fontWeight: 560 }}>State income tax</td>
              <td className="small dim">State revenue dept.</td>
              <td className="money">{money(state)}</td>
              <td className="money dim">—</td>
              <td className="money">{money(state)}</td>
            </tr>
            {sdi > 0 && (
              <tr>
                <td style={{ fontWeight: 560 }}>State disability (SDI)</td>
                <td className="small dim">State</td>
                <td className="money">{money(sdi)}</td>
                <td className="money dim">—</td>
                <td className="money">{money(sdi)}</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}>Total liability</td>
              <td className="money">{money(totals.eeTax)}</td>
              <td className="money">{money(totals.erTax)}</td>
              <td className="money">{money(totals.eeTax + totals.erTax)}</td>
            </tr>
          </tfoot>
        </table>
      </Card>

      <div className="col gap-16">
        <Card title="Deposit summary">
          <KV k="Form 941 deposit" v={<Money cents={form941} bold />} />
          <KV k="Form 940 (FUTA)" v={<Money cents={futa} />} />
          <KV k="State withholding" v={<Money cents={state + sdi} />} />
          <KV k="State unemployment" v={<Money cents={suta} />} />

          <div className="panel mt-16">
            <Banner variant="warn">
              Aurum calculates and reports these amounts but does not file or remit them. Deposit
              federal taxes through EFTPS on your assigned schedule, and file state returns with
              each state agency.
            </Banner>
          </div>
        </Card>

        <Card title="Split of every dollar" subtitle="Where the gross wages went">
          <Donut
            data={[
              { label: 'Net to employees', value: run.total_net_cents },
              { label: 'Employee taxes', value: totals.eeTax },
              { label: 'Deductions', value: totals.deductions },
            ].filter((d) => d.value > 0)}
            centerLabel="Gross"
            centerValue={moneyWhole(run.total_gross_cents)}
            size={168}
          />
        </Card>
      </div>
    </div>
  );
}

// ── disburse modal ─────────────────────────────────────────────────────────

function DisburseModal({ open, runId, onClose, onDone }) {
  const toast = useToast();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  const { data: pre, loading } = useAsync(
    () => (open ? Banking.preflight(runId) : Promise.resolve(null)),
    [open, runId]
  );

  const send = async () => {
    setBusy(true);
    try {
      const result = await Banking.disburse(runId, { confirm: true });
      toast.success(
        result.live ? 'Payments submitted to your bank' : 'Payments submitted (sandbox)',
        `${result.submitted} ACH credits totaling ${money(result.totalCents)}, effective ${formatDate(result.effectiveDate)}.`
      );
      onDone();
    } catch (err) {
      toast.error('Could not submit payments', err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <Modal
      open
      onClose={onClose}
      title="Fund and send payments"
      subtitle="This is the step that moves money."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            icon={IconSend}
            onClick={send}
            loading={busy}
            disabled={!pre?.ready || !confirmed}
          >
            Submit ACH batch
          </Button>
        </>
      }
    >
      {loading || !pre ? (
        <LoadingBlock label="Running pre-flight checks…" height={200} />
      ) : (
        <div className="col gap-16">
          {pre.live ? (
            <Banner variant="bad" icon={IconShield}>
              <strong>Live ACH provider is configured.</strong> Submitting this batch originates
              real ACH credits and debits your funding account. This cannot be undone once the
              file is transmitted.
            </Banner>
          ) : (
            <Banner variant="warn">
              <strong>Sandbox mode.</strong> This simulates the full ACH lifecycle — submitted,
              in transit, settled — without touching a real bank. Set <code>BANK_PROVIDER=ach</code>{' '}
              with your processor's credentials to go live.
            </Banner>
          )}

          {pre.blockers.length > 0 && (
            <Banner variant="bad">
              <strong>Can't submit yet:</strong>
              <ul style={{ margin: '6px 0 0 18px' }}>
                {pre.blockers.map((b) => <li key={b}>{b}</li>)}
              </ul>
            </Banner>
          )}

          {pre.warnings.map((w) => <Banner key={w} variant="warn">{w}</Banner>)}

          <div className="stat-grid">
            <div className="panel">
              <div className="eyebrow">Total to send</div>
              <div className="num" style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 3 }}>
                {money(pre.totalNetCents)}
              </div>
            </div>
            <div className="panel">
              <div className="eyebrow">Direct deposits</div>
              <div className="num" style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 3 }}>
                {pre.directDepositCount}
              </div>
            </div>
            <div className="panel">
              <div className="eyebrow">Paper checks</div>
              <div className="num" style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 3 }}>
                {pre.checkCount}
              </div>
            </div>
          </div>

          {pre.funding && (
            <div className="panel row gap-12">
              <BankGlyph size={38} />
              <div className="grow">
                <div style={{ fontWeight: 580 }}>{pre.funding.nickname ?? pre.funding.institution_name}</div>
                <div className="tiny dim">
                  {titleCase(pre.funding.account_type)} ••{pre.funding.account_last4} · balance {money(pre.funding.balance_cents)}
                </div>
              </div>
              <div className="text-right">
                <div className="eyebrow">After this run</div>
                <div className="mono small">{money(pre.funding.balance_cents - pre.totalNetCents)}</div>
              </div>
            </div>
          )}

          {pre.missingBank.length > 0 && (
            <div className="panel">
              <div className="eyebrow mb-8">Will receive a paper check</div>
              {pre.missingBank.map((m) => (
                <div className="row-between small" key={m.employeeId} style={{ padding: '3px 0' }}>
                  <span>{m.name}</span>
                  <span className="mono dim">{money(m.netCents)}</span>
                </div>
              ))}
            </div>
          )}

          <KV k="Effective date" v={formatDate(pre.effectiveDate)} />
          <KV k="Estimated tax liability" v={<Money cents={pre.estimatedTaxLiabilityCents} />} />

          {pre.ready && (
            <label className="checkbox" style={{ marginTop: 4 }}>
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span className="checkbox__box">
                <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="#05070f" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m2 6.2 2.8 2.8L10 3.5" />
                </svg>
              </span>
              <span className="checkbox__text">
                I've reviewed the amounts and authorize sending {money(pre.totalNetCents)} to{' '}
                {pre.directDepositCount} {pre.directDepositCount === 1 ? 'employee' : 'employees'}.
              </span>
            </label>
          )}
        </div>
      )}
    </Modal>
  );
}
