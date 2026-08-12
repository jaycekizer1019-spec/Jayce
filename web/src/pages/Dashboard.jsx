import { Link, useNavigate } from 'react-router-dom';

import { HeroArt, ProgressRing } from '../components/Visuals.jsx';
import {
  Avatar, Badge, Button, Card, Empty, KV, LoadingBlock, Money, PersonCell,
  Stat, StatusBadge,
} from '../components/UI.jsx';
import { AreaChart, Donut, RankedBars, Sparkline } from '../components/Charts.jsx';
import {
  IconArrowRight, IconBank, IconCalendar, IconChart, IconClock, IconCoins,
  IconPlus, IconTrendUp, IconUsers, IconWallet, IconZap,
} from '../components/Icons.jsx';
import { useAsync, useTicker } from '../lib/useAsync.js';
import { Reports } from '../lib/api.js';
import {
  elapsed, formatDate, hours, money, moneyCompact, moneyWhole, number, relative, titleCase,
} from '../lib/format.js';

export default function DashboardPage() {
  const navigate = useNavigate();
  const { data, loading } = useAsync(() => Reports.dashboard(), []);
  useTicker(60_000); // keeps the "clocked in for…" counters honest

  if (loading) return <div className="page"><LoadingBlock label="Loading your workspace…" height={400} /></div>;
  if (!data) return <div className="page"><Empty title="Couldn't load the dashboard" text="Check that the API is running." /></div>;

  const { headcount, ytd, trend, byDepartment, upcoming, pendingTimeOff, clockedIn, unapprovedHours, funding, inFlight } = data;

  const fundingTotal = funding.reduce((s, f) => s + f.balance_cents, 0);
  const nextRun = upcoming[0];
  const trendNet = trend.map((t) => t.total_net_cents);
  const avgCheck = ytd.gross > 0 && headcount.active > 0 ? Math.round(ytd.net / Math.max(1, trend.length) / headcount.active) : 0;

  return (
    <div className="page">
      {/* ── hero ─────────────────────────────────────────────────────── */}
      <section className="hero animate-in">
        <div className="hero__glow" />
        <HeroArt />

        <div className="hero__content">
          <span className="hero__eyebrow">
            <IconZap size={12} />
            {data.year} payroll year
          </span>

          <h1 className="hero__title">
            Everything for payday,
            <br />
            <span className="gradient-text">in one place.</span>
          </h1>

          <p className="hero__sub">
            {headcount.active} active {headcount.active === 1 ? 'person' : 'people'} on payroll
            {nextRun
              ? <> · next run <strong>{formatDate(nextRun.pay_date)}</strong> ({relative(nextRun.pay_date)})</>
              : ' · no run scheduled yet'}
            {unapprovedHours.n > 0 && <> · <strong>{hours(unapprovedHours.h)}</strong> awaiting approval</>}
          </p>

          <div className="hero__actions">
            <Button variant="primary" icon={IconWallet} onClick={() => navigate('/payroll')}>
              {nextRun ? 'Continue pay run' : 'Start a pay run'}
            </Button>
            <Button icon={IconPlus} onClick={() => navigate('/employees')}>Add employee</Button>
            <Button variant="ghost" icon={IconCalendar} onClick={() => navigate('/schedule')}>Open schedule</Button>
          </div>

          <div className="hero__stats">
            <div>
              <div className="hero__stat-label">YTD gross</div>
              <div className="hero__stat-value">{moneyWhole(ytd.gross)}</div>
            </div>
            <div>
              <div className="hero__stat-label">YTD net paid</div>
              <div className="hero__stat-value">{moneyWhole(ytd.net)}</div>
            </div>
            <div>
              <div className="hero__stat-label">Tax withheld</div>
              <div className="hero__stat-value">{moneyWhole(ytd.employeeTax + ytd.employerTax)}</div>
            </div>
            <div>
              <div className="hero__stat-label">Hours logged</div>
              <div className="hero__stat-value">{number(Math.round(ytd.hours))}</div>
            </div>
          </div>
        </div>
      </section>

      {/* ── stat tiles ───────────────────────────────────────────────── */}
      <div className="stat-grid mb-16">
        <Stat
          label="Total cost of labor"
          value={moneyWhole(ytd.cost)}
          meta={`Gross + employer taxes, ${data.year} YTD`}
          accent="rgba(99,102,241,0.4)"
          icon={IconCoins}
        >
          {trendNet.length > 1 && <div className="stat__spark"><Sparkline data={trendNet} color="#818cf8" /></div>}
        </Stat>

        <Stat
          label="Headcount"
          value={number(headcount.active)}
          meta={`${headcount.contractors} contractor${headcount.contractors === 1 ? '' : 's'} · ${headcount.onboarding} onboarding`}
          accent="rgba(34,211,238,0.36)"
          icon={IconUsers}
        />

        <Stat
          label="Overtime hours"
          value={number(Math.round(ytd.overtimeHours))}
          meta={ytd.hours > 0 ? `${((ytd.overtimeHours / ytd.hours) * 100).toFixed(1)}% of all hours` : 'No hours yet'}
          accent="rgba(245,158,11,0.34)"
          icon={IconClock}
        />

        <Stat
          label="Funding available"
          value={moneyWhole(fundingTotal)}
          meta={
            inFlight.n > 0
              ? `${inFlight.n} payment${inFlight.n === 1 ? '' : 's'} in flight · ${money(inFlight.amount)}`
              : `${funding.length} account${funding.length === 1 ? '' : 's'} connected`
          }
          accent="rgba(16,185,129,0.34)"
          icon={IconBank}
        />
      </div>

      {/* ── charts ───────────────────────────────────────────────────── */}
      <div className="grid grid--sidebar mb-16">
        <Card
          title="Payroll over time"
          subtitle="Net paid per run, most recent last"
          actions={<Link to="/reports" className="btn btn--ghost btn--sm">Reports <IconArrowRight size={13} /></Link>}
        >
          {trend.length > 1 ? (
            <AreaChart
              data={trend.map((t) => ({ label: formatDate(t.pay_date, { month: 'short', day: 'numeric' }), value: t.total_net_cents }))}
              label="Net paid"
              color="#22d3ee"
              height={250}
            />
          ) : (
            <Empty
              icon={IconChart}
              title="Not enough history yet"
              text="Once you've completed a couple of pay runs, the trend line shows up here."
            />
          )}
        </Card>

        <Card title="Cost by department" subtitle={`${data.year} gross wages`}>
          {byDepartment.some((d) => d.gross > 0) ? (
            <Donut
              data={byDepartment.filter((d) => d.gross > 0).map((d) => ({ label: d.department, value: d.gross }))}
              centerLabel="Total gross"
              centerValue={moneyCompact(ytd.gross)}
              size={176}
            />
          ) : (
            <RankedBars
              data={byDepartment.map((d) => ({ label: d.department, value: d.headcount, sub: `${d.headcount} on staff` }))}
              formatter={(v) => `${v}`}
            />
          )}
        </Card>
      </div>

      {/* ── operational panels ───────────────────────────────────────── */}
      <div className="grid grid--3">
        <Card
          title="On the clock"
          subtitle={clockedIn.length ? `${clockedIn.length} working now` : 'Nobody clocked in'}
          actions={<Link to="/timesheets" className="btn btn--ghost btn--sm">Time</Link>}
          pad={false}
        >
          {clockedIn.length === 0 ? (
            <Empty icon={IconClock} title="All clear" text="No one is currently clocked in." />
          ) : (
            <div style={{ padding: 8, maxHeight: 320, overflowY: 'auto' }}>
              {clockedIn.map((c) => (
                <div className="list-row" key={c.id}>
                  <Avatar name={c.display_name} seed={c.avatar_seed} size="sm" live />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="small truncate" style={{ fontWeight: 560 }}>{c.display_name}</div>
                    <div className="tiny dim truncate">{c.job_title ?? '—'}</div>
                  </div>
                  <Badge variant="ok" live>{elapsed(c.clock_in)}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Upcoming pay runs"
          subtitle={upcoming.length ? `${upcoming.length} in progress` : 'Nothing scheduled'}
          actions={<Link to="/payroll" className="btn btn--ghost btn--sm">Payroll</Link>}
          pad={false}
        >
          {upcoming.length === 0 ? (
            <Empty
              icon={IconWallet}
              title="No open runs"
              text="Start a pay run when you're ready to pay the team."
              action={<Button size="sm" variant="primary" onClick={() => navigate('/payroll')}>Start a run</Button>}
            />
          ) : (
            <div style={{ padding: 8 }}>
              {upcoming.map((r) => (
                <Link className="list-row" key={r.id} to={`/payroll/runs/${r.id}`}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="small truncate" style={{ fontWeight: 560 }}>
                      {formatDate(r.period_start, { month: 'short', day: 'numeric' })} – {formatDate(r.period_end)}
                    </div>
                    <div className="tiny dim">
                      Pays {formatDate(r.pay_date)} · {r.employee_count} {r.employee_count === 1 ? 'person' : 'people'}
                    </div>
                  </div>
                  <div className="col" style={{ alignItems: 'flex-end', gap: 3 }}>
                    <Money cents={r.total_net_cents} className="small" bold />
                    <StatusBadge status={r.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Needs your attention"
          subtitle="Approvals and blockers"
          pad={false}
        >
          <div style={{ padding: 8 }}>
            {unapprovedHours.n > 0 && (
              <Link className="list-row" to="/timesheets">
                <div className="empty__icon" style={{ width: 34, height: 34, borderRadius: 9 }}>
                  <IconClock size={15} />
                </div>
                <div className="grow">
                  <div className="small" style={{ fontWeight: 560 }}>{unapprovedHours.n} unapproved entries</div>
                  <div className="tiny dim">{hours(unapprovedHours.h)} waiting to be reviewed</div>
                </div>
                <IconArrowRight size={15} className="dim" />
              </Link>
            )}

            {pendingTimeOff.map((r) => (
              <Link className="list-row" key={r.id} to="/schedule">
                <Avatar name={r.display_name} seed={r.avatar_seed} size="sm" />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="small truncate" style={{ fontWeight: 560 }}>{r.display_name}</div>
                  <div className="tiny dim truncate">
                    {titleCase(r.kind)} · {formatDate(r.start_date, { month: 'short', day: 'numeric' })}–{formatDate(r.end_date, { month: 'short', day: 'numeric' })}
                  </div>
                </div>
                <Badge variant="warn">Pending</Badge>
              </Link>
            ))}

            {funding.length === 0 && (
              <Link className="list-row" to="/banking">
                <div className="empty__icon" style={{ width: 34, height: 34, borderRadius: 9 }}>
                  <IconBank size={15} />
                </div>
                <div className="grow">
                  <div className="small" style={{ fontWeight: 560 }}>No funding account</div>
                  <div className="tiny dim">Connect a bank to pay by direct deposit</div>
                </div>
                <IconArrowRight size={15} className="dim" />
              </Link>
            )}

            {unapprovedHours.n === 0 && pendingTimeOff.length === 0 && funding.length > 0 && (
              <Empty icon={IconTrendUp} title="You're all caught up" text="No approvals or blockers right now." />
            )}
          </div>
        </Card>
      </div>

      {/* ── funding readout ──────────────────────────────────────────── */}
      {funding.length > 0 && nextRun && (
        <Card className="mt-16" title="Funding readiness" subtitle={`For the run paying ${formatDate(nextRun.pay_date)}`}>
          <div className="row gap-24 wrap">
            <ProgressRing
              value={fundingTotal}
              max={Math.max(nextRun.total_net_cents, 1)}
              label={nextRun.total_net_cents > 0
                ? `${Math.min(999, Math.round((fundingTotal / nextRun.total_net_cents) * 100))}%`
                : '—'}
              sublabel="covered"
              color={fundingTotal >= nextRun.total_net_cents ? '#34d399' : '#fbbf24'}
            />
            <div className="grow" style={{ minWidth: 240 }}>
              <KV k="Available to draw" v={<Money cents={fundingTotal} bold />} />
              <KV k="Net owed this run" v={<Money cents={nextRun.total_net_cents} />} />
              <KV
                k="After payday"
                v={<Money cents={fundingTotal - nextRun.total_net_cents} className={fundingTotal >= nextRun.total_net_cents ? 'pos' : 'neg'} />}
              />
              <KV k="Employees" v={`${nextRun.employee_count}`} />
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
