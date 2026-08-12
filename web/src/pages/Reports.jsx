import { useState } from 'react';

import { Badge, Button, Card, Empty, KV, LoadingBlock, Money, PersonCell, Select, Tabs } from '../components/UI.jsx';
import { BarChart, RankedBars, AreaChart } from '../components/Charts.jsx';
import { IconChart, IconDownload, IconFile } from '../components/Icons.jsx';
import { useAsync } from '../lib/useAsync.js';
import { Reports } from '../lib/api.js';
import { addDays, formatDate, formatDateTime, hours, money, moneyWhole, titleCase, today } from '../lib/format.js';

const TABS = [
  { value: 'tax', label: 'Tax liability' },
  { value: 'ytd', label: 'Employee YTD' },
  { value: 'labor', label: 'Labor cost' },
  { value: 'audit', label: 'Audit log' },
];

export default function ReportsPage() {
  const [tab, setTab] = useState('tax');
  const year = new Date().getFullYear();

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-head__title">Reports</h1>
          <p className="page-head__sub">
            Tax deposits owed, per-employee year-to-date totals for W-2 prep, labor cost by
            department, and a full audit trail of who did what.
          </p>
        </div>
      </div>

      <div className="mb-16">
        <Tabs tabs={TABS} value={tab} onChange={setTab} variant="tabs--line" />
      </div>

      {tab === 'tax' && <TaxLiability year={year} />}
      {tab === 'ytd' && <YtdReport year={year} />}
      {tab === 'labor' && <LaborReport />}
      {tab === 'audit' && <AuditLog />}
    </div>
  );
}

// ── tax liability ──────────────────────────────────────────────────────────

function TaxLiability({ year }) {
  const { data, loading } = useAsync(() => Reports.taxLiability({ year }), [year]);
  if (loading) return <LoadingBlock label="Building tax report…" />;
  if (!data) return <Empty title="No data" />;

  const { quarters, byState, totals } = data;

  const chartData = quarters.map((q) => ({
    label: `Q${q.quarter}`,
    values: [q.fedIncome, q.socialSecurity, q.medicare, q.stateIncome, q.futa + q.suta],
  }));

  return (
    <div className="col gap-16">
      <div className="stat-grid">
        <div className="stat" style={{ '--stat-accent': 'rgba(99,102,241,0.36)' }}>
          <div className="stat__label">Form 941 deposits</div>
          <div className="stat__value">{moneyWhole(totals.form941 ?? 0)}</div>
          <div className="stat__meta">Federal income tax + both halves of FICA</div>
        </div>
        <div className="stat" style={{ '--stat-accent': 'rgba(245,158,11,0.32)' }}>
          <div className="stat__label">Form 940 (FUTA)</div>
          <div className="stat__value">{moneyWhole(totals.form940 ?? 0)}</div>
          <div className="stat__meta">0.6% on the first $7,000 per employee</div>
        </div>
        <div className="stat" style={{ '--stat-accent': 'rgba(34,211,238,0.32)' }}>
          <div className="stat__label">State withholding</div>
          <div className="stat__value">{moneyWhole((totals.stateIncome ?? 0) + (totals.sdi ?? 0))}</div>
          <div className="stat__meta">Across {byState.filter((s) => s.stateIncome > 0).length} states</div>
        </div>
        <div className="stat" style={{ '--stat-accent': 'rgba(16,185,129,0.32)' }}>
          <div className="stat__label">Taxable wages</div>
          <div className="stat__value">{moneyWhole(totals.taxableWages ?? 0)}</div>
          <div className="stat__meta">{year} year to date</div>
        </div>
      </div>

      <Card title="Liability by quarter" subtitle={`${year} — employee withholding plus the employer share`}>
        {quarters.length ? (
          <BarChart
            data={chartData}
            series={['Federal income', 'Social Security', 'Medicare', 'State income', 'Unemployment']}
            height={280}
          />
        ) : (
          <Empty icon={IconChart} title="No processed runs this year" />
        )}
      </Card>

      <div className="grid grid--2">
        <Card title="Quarterly detail" pad={false}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Quarter</th><th className="right">Taxable wages</th><th className="right">Federal</th>
                  <th className="right">FICA</th><th className="right">State</th><th className="right">FUTA/SUTA</th>
                </tr>
              </thead>
              <tbody>
                {quarters.map((q) => (
                  <tr key={q.quarter}>
                    <td style={{ fontWeight: 580 }}>Q{q.quarter}</td>
                    <td className="money">{money(q.taxableWages)}</td>
                    <td className="money">{money(q.fedIncome)}</td>
                    <td className="money">{money(q.socialSecurity + q.medicare)}</td>
                    <td className="money">{money(q.stateIncome + q.sdi)}</td>
                    <td className="money">{money(q.futa + q.suta)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td className="money">{money(totals.taxableWages ?? 0)}</td>
                  <td className="money">{money(totals.fedIncome ?? 0)}</td>
                  <td className="money">{money((totals.socialSecurity ?? 0) + (totals.medicare ?? 0))}</td>
                  <td className="money">{money((totals.stateIncome ?? 0) + (totals.sdi ?? 0))}</td>
                  <td className="money">{money((totals.futa ?? 0) + (totals.suta ?? 0))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>

        <Card title="By state" subtitle="Where you have withholding obligations">
          {byState.length ? (
            <RankedBars
              data={byState.map((s) => ({
                label: s.state,
                value: s.stateIncome + s.sdi,
                sub: `${s.employees} employee${s.employees === 1 ? '' : 's'}${s.suta ? ` · SUTA ${money(s.suta)}` : ''}`,
              }))}
            />
          ) : (
            <Empty title="No state data" />
          )}
        </Card>
      </div>
    </div>
  );
}

// ── employee YTD ───────────────────────────────────────────────────────────

function YtdReport({ year }) {
  const { data, loading } = useAsync(() => Reports.ytd({ year }), [year]);
  if (loading) return <LoadingBlock label="Building YTD report…" />;

  const rows = data?.rows ?? [];

  const exportCsv = () => {
    const header = [
      'Employee number', 'Name', 'Department', 'State', 'SSN last 4', 'Filing status',
      'Gross', 'Pre-tax', 'Taxable', 'Federal', 'Social Security', 'Medicare',
      'State', 'SDI', 'Post-tax', 'Net', 'Hours', 'Checks',
    ];
    const lines = rows.map((r) => [
      r.employee_number, r.display_name, r.department ?? '', r.state_code ?? '',
      r.ssn_last4 ?? '', r.filing_status ?? '',
      (r.gross / 100).toFixed(2), (r.pretax / 100).toFixed(2), (r.taxable / 100).toFixed(2),
      (r.fedIncome / 100).toFixed(2), (r.socialSecurity / 100).toFixed(2), (r.medicare / 100).toFixed(2),
      (r.stateIncome / 100).toFixed(2), (r.sdi / 100).toFixed(2), (r.posttax / 100).toFixed(2),
      (r.net / 100).toFixed(2), r.hours.toFixed(2), r.checks,
    ]);

    const csv = [header, ...lines]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `aurum-ytd-${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (rows.length === 0) {
    return <Card><Empty icon={IconFile} title="No paychecks this year" text="YTD totals appear after the first processed pay run." /></Card>;
  }

  return (
    <Card
      title={`Employee year-to-date · ${year}`}
      subtitle="The basis for each employee's W-2"
      actions={<Button size="sm" icon={IconDownload} onClick={exportCsv}>Export CSV</Button>}
      pad={false}
    >
      <div className="table-wrap" style={{ maxHeight: '68vh' }}>
        <table className="table">
          <thead>
            <tr>
              <th>Employee</th><th>State</th><th className="right">Checks</th><th className="right">Hours</th>
              <th className="right">Gross</th><th className="right">Pre-tax</th><th className="right">Taxable</th>
              <th className="right">Federal</th><th className="right">Soc. Sec.</th><th className="right">Medicare</th>
              <th className="right">State</th><th className="right">Net</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <PersonCell name={r.display_name} sub={`${r.employee_number}${r.ssn_last4 ? ` · ••${r.ssn_last4}` : ''}`} size="xs" />
                </td>
                <td className="small muted">{r.state_code ?? '—'}</td>
                <td className="money dim">{r.checks}</td>
                <td className="money dim">{r.hours.toFixed(1)}</td>
                <td className="money">{money(r.gross)}</td>
                <td className="money dim">{r.pretax ? `−${money(r.pretax)}` : '—'}</td>
                <td className="money">{money(r.taxable)}</td>
                <td className="money dim">{money(r.fedIncome)}</td>
                <td className="money dim">{money(r.socialSecurity)}</td>
                <td className="money dim">{money(r.medicare)}</td>
                <td className="money dim">{money(r.stateIncome + r.sdi)}</td>
                <td className="money" style={{ fontWeight: 650 }}>{money(r.net)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}>{rows.length} employees</td>
              <td className="money">{money(sum(rows, 'gross'))}</td>
              <td className="money">−{money(sum(rows, 'pretax'))}</td>
              <td className="money">{money(sum(rows, 'taxable'))}</td>
              <td className="money">{money(sum(rows, 'fedIncome'))}</td>
              <td className="money">{money(sum(rows, 'socialSecurity'))}</td>
              <td className="money">{money(sum(rows, 'medicare'))}</td>
              <td className="money">{money(sum(rows, 'stateIncome') + sum(rows, 'sdi'))}</td>
              <td className="money">{money(sum(rows, 'net'))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  );
}

const sum = (rows, key) => rows.reduce((s, r) => s + (r[key] ?? 0), 0);

// ── labor cost ─────────────────────────────────────────────────────────────

function LaborReport() {
  const [from, setFrom] = useState(() => addDays(today(), -29));
  const [to, setTo] = useState(() => today());

  const { data, loading } = useAsync(() => Reports.labor({ from, to }), [from, to]);

  return (
    <div className="col gap-16">
      <Card>
        <div className="row gap-12 wrap">
          <div className="field">
            <label className="label">From</label>
            <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 170 }} />
          </div>
          <div className="field">
            <label className="label">To</label>
            <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 170 }} />
          </div>
          <div className="row gap-8" style={{ alignSelf: 'flex-end', paddingBottom: 2 }}>
            {[[7, 'Last 7 days'], [30, 'Last 30'], [90, 'Last 90']].map(([days, label]) => (
              <button key={days} className="chip" onClick={() => { setFrom(addDays(today(), -(days - 1))); setTo(today()); }}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {loading ? (
        <LoadingBlock label="Calculating labor cost…" />
      ) : !data || data.daily.length === 0 ? (
        <Card><Empty icon={IconChart} title="No hours in this range" text="Log some time first, or widen the date range." /></Card>
      ) : (
        <>
          <Card title="Daily labor cost" subtitle="Estimated from hourly rates and logged hours">
            <AreaChart
              data={data.daily.map((d) => ({
                label: formatDate(d.date, { month: 'short', day: 'numeric' }),
                value: d.estimatedCents,
              }))}
              color="#a855f7"
              label="Estimated cost"
              height={250}
            />
          </Card>

          <div className="grid grid--2">
            <Card title="By department" pad={false}>
              <table className="table">
                <thead>
                  <tr><th>Department</th><th className="right">People</th><th className="right">Hours</th><th className="right">Est. cost</th></tr>
                </thead>
                <tbody>
                  {data.byDepartment.map((d) => (
                    <tr key={d.department}>
                      <td style={{ fontWeight: 560 }}>{d.department}</td>
                      <td className="money dim">{d.employees}</td>
                      <td className="money">{d.hours.toFixed(1)}</td>
                      <td className="money" style={{ fontWeight: 620 }}>{money(d.estimatedCents)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td className="money">{sum(data.byDepartment, 'employees')}</td>
                    <td className="money">{sum(data.byDepartment, 'hours').toFixed(1)}</td>
                    <td className="money">{money(sum(data.byDepartment, 'estimatedCents'))}</td>
                  </tr>
                </tfoot>
              </table>
            </Card>

            <Card title="Cost share" subtitle="Which teams drive the wage bill">
              <RankedBars
                data={data.byDepartment.map((d) => ({
                  label: d.department,
                  value: d.estimatedCents,
                  sub: `${d.hours.toFixed(0)} hours · ${d.employees} people`,
                }))}
              />
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

// ── audit ──────────────────────────────────────────────────────────────────

function AuditLog() {
  const { data, loading } = useAsync(() => Reports.audit({ limit: 200 }), []);
  if (loading) return <LoadingBlock label="Loading audit log…" />;

  const entries = data?.entries ?? [];
  if (entries.length === 0) {
    return <Card><Empty icon={IconFile} title="Nothing logged yet" /></Card>;
  }

  const toneFor = (action) => {
    if (action.includes('disburse') || action.includes('approve')) return 'ok';
    if (action.includes('delete') || action.includes('cancel') || action.includes('failed')) return 'bad';
    if (action.includes('bank') || action.includes('tax')) return 'brand';
    return 'neutral';
  };

  return (
    <Card title="Audit log" subtitle="Every state-changing action, newest first" pad={false}>
      <div className="table-wrap" style={{ maxHeight: '70vh' }}>
        <table className="table">
          <thead>
            <tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Summary</th></tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{formatDateTime(e.created_at)}</td>
                <td className="small">{e.actor_email ?? 'system'}</td>
                <td><Badge variant={toneFor(e.action)}>{e.action}</Badge></td>
                <td className="small dim">{titleCase(e.entity)}</td>
                <td className="small">{e.summary ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
