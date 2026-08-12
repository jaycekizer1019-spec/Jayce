import { Link, useParams } from 'react-router-dom';

import { Avatar, Badge, Button, Empty, LoadingBlock, StatusBadge } from '../components/UI.jsx';
import { BrandMark } from '../components/Visuals.jsx';
import { IconChevronLeft, IconPrint } from '../components/Icons.jsx';
import { useAsync } from '../lib/useAsync.js';
import { Payroll } from '../lib/api.js';
import { formatDate, hours, money, titleCase } from '../lib/format.js';

export default function PaystubPage() {
  const { id } = useParams();
  const { data, loading } = useAsync(() => Payroll.paycheck(id), [id]);

  if (loading) return <div className="page"><LoadingBlock label="Loading pay stub…" height={400} /></div>;
  if (!data) return <div className="page"><Empty title="Pay stub not found" /></div>;

  const { paycheck: p, run, company, payment, taxProfile, ytd } = data;
  const detail = p.detail ?? { earnings: [], preTax: [], taxes: [], postTax: [], employer: [] };

  const totalEarnings = detail.earnings.reduce((s, l) => s + l.amountCents, 0);
  const totalTaxes = detail.taxes.reduce((s, l) => s + l.amountCents, 0);
  const totalPreTax = detail.preTax.reduce((s, l) => s + l.amountCents, 0);
  const totalPostTax = detail.postTax.reduce((s, l) => s + l.amountCents, 0);
  const totalHours = p.regular_hours + p.overtime_hours + p.doubletime_hours + p.pto_hours + p.holiday_hours;

  return (
    <div className="page">
      <div className="row-between mb-16 no-print">
        <Link to={`/payroll/runs/${run.id}`} className="btn btn--ghost btn--sm">
          <IconChevronLeft size={14} /> Back to pay run
        </Link>
        <Button icon={IconPrint} onClick={() => window.print()}>Print / save PDF</Button>
      </div>

      <div className="stub animate-in">
        {/* header */}
        <header className="stub__head">
          <div className="row-between wrap" style={{ gap: 18, position: 'relative', zIndex: 1 }}>
            <div className="row gap-12">
              <div className="brand__mark" style={{ width: 40, height: 40 }}><BrandMark size={25} /></div>
              <div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem', letterSpacing: '-0.02em' }}>
                  {company.legal_name}
                </div>
                <div className="tiny dim">
                  {[company.address_line1, company.city, company.state, company.postal_code].filter(Boolean).join(', ')}
                  {company.ein && ` · EIN ${company.ein}`}
                </div>
              </div>
            </div>

            <div className="text-right">
              <div className="eyebrow">Earnings statement</div>
              <div className="small" style={{ marginTop: 3 }}>
                Check #{p.check_number} · Pay date {formatDate(run.pay_date)}
              </div>
              <div className="tiny dim">
                Period {formatDate(run.period_start)} – {formatDate(run.period_end)}
              </div>
            </div>
          </div>
        </header>

        {/* employee + net */}
        <div className="stub__net">
          <div className="row gap-14">
            <Avatar name={p.display_name} seed={p.avatar_seed} size="lg" />
            <div>
              <div style={{ fontSize: '1.12rem', fontWeight: 660, letterSpacing: '-0.02em' }}>{p.display_name}</div>
              <div className="tiny dim">
                {p.job_title ?? '—'}{p.department ? ` · ${p.department}` : ''} · {p.employee_number}
              </div>
              <div className="tiny dim" style={{ marginTop: 2 }}>
                {taxProfile?.ssn_last4 ? `SSN ••• •• ${taxProfile.ssn_last4} · ` : ''}
                {taxProfile ? titleCase(taxProfile.filing_status) : '—'}
                {taxProfile?.state_code ? ` · ${taxProfile.state_code}` : ''}
              </div>
            </div>
          </div>

          <div className="text-right">
            <div className="eyebrow">Net pay this period</div>
            <div className="stub__net-value">{money(p.net_cents)}</div>
            <div className="row gap-8" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
              <Badge variant={p.payment_method === 'direct_deposit' ? 'info' : 'neutral'}>
                {p.payment_method === 'direct_deposit' ? 'Direct deposit' : 'Paper check'}
              </Badge>
              {payment && <StatusBadge status={payment.status} />}
            </div>
          </div>
        </div>

        {/* line items */}
        <div className="stub__cols">
          <div className="stub__col">
            <div className="stub__section-title">Earnings</div>
            {detail.earnings.map((l, i) => (
              <div className="stub__line" key={i}>
                <span className="stub__line-label">
                  {l.label}
                  {l.hours > 0 && (
                    <span className="stub__line-sub">
                      {l.hours.toFixed(2)}h{l.rateCents ? ` @ ${money(l.rateCents)}` : ''}
                    </span>
                  )}
                </span>
                <span className="stub__line-value">{money(l.amountCents)}</span>
              </div>
            ))}
            {p.reimbursement_cents > 0 && (
              <div className="stub__line">
                <span className="stub__line-label">
                  Reimbursement<span className="stub__line-sub">not taxable</span>
                </span>
                <span className="stub__line-value">{money(p.reimbursement_cents)}</span>
              </div>
            )}
            <div className="stub__total">
              <span>Gross pay</span>
              <span className="mono">{money(p.gross_cents)}</span>
            </div>

            {detail.preTax.length > 0 && (
              <>
                <div className="stub__section-title" style={{ marginTop: 22 }}>Pre-tax deductions</div>
                {detail.preTax.map((l, i) => (
                  <div className="stub__line" key={i}>
                    <span className="stub__line-label">{l.label}</span>
                    <span className="stub__line-value neg">−{money(l.amountCents)}</span>
                  </div>
                ))}
                <div className="stub__total">
                  <span>Taxable wages</span>
                  <span className="mono">{money(p.taxable_cents)}</span>
                </div>
              </>
            )}

            {detail.employer.length > 0 && (
              <>
                <div className="stub__section-title" style={{ marginTop: 22 }}>Employer contributions</div>
                {detail.employer.filter((l) => l.amountCents > 0).map((l, i) => (
                  <div className="stub__line" key={i}>
                    <span className="stub__line-label dim">{l.label}</span>
                    <span className="stub__line-value dim">{money(l.amountCents)}</span>
                  </div>
                ))}
                <p className="hint" style={{ marginTop: 8 }}>
                  Paid by the employer. These never reduce your take-home pay.
                </p>
              </>
            )}
          </div>

          <div className="stub__col">
            <div className="stub__section-title">Taxes withheld</div>
            {detail.taxes.length === 0 ? (
              <p className="small dim">No withholding on this check.</p>
            ) : (
              detail.taxes.map((l, i) => (
                <div className="stub__line" key={i}>
                  <span className="stub__line-label">{l.label}</span>
                  <span className="stub__line-value neg">−{money(l.amountCents)}</span>
                </div>
              ))
            )}
            <div className="stub__total">
              <span>Total taxes</span>
              <span className="mono neg">−{money(totalTaxes)}</span>
            </div>

            {detail.postTax.length > 0 && (
              <>
                <div className="stub__section-title" style={{ marginTop: 22 }}>Post-tax deductions</div>
                {detail.postTax.map((l, i) => (
                  <div className="stub__line" key={i}>
                    <span className="stub__line-label">{l.label}</span>
                    <span className="stub__line-value neg">−{money(l.amountCents)}</span>
                  </div>
                ))}
                <div className="stub__total">
                  <span>Total post-tax</span>
                  <span className="mono neg">−{money(totalPostTax)}</span>
                </div>
              </>
            )}

            <div className="stub__section-title" style={{ marginTop: 22 }}>Hours</div>
            {p.regular_hours > 0 && <StubLine label="Regular" value={`${p.regular_hours.toFixed(2)}h`} />}
            {p.overtime_hours > 0 && <StubLine label="Overtime" value={`${p.overtime_hours.toFixed(2)}h`} />}
            {p.doubletime_hours > 0 && <StubLine label="Double time" value={`${p.doubletime_hours.toFixed(2)}h`} />}
            {p.pto_hours > 0 && <StubLine label="PTO / sick" value={`${p.pto_hours.toFixed(2)}h`} />}
            {p.holiday_hours > 0 && <StubLine label="Holiday" value={`${p.holiday_hours.toFixed(2)}h`} />}
            <div className="stub__total">
              <span>Total hours</span>
              <span className="mono">{totalHours.toFixed(2)}h</span>
            </div>

            <div
              style={{
                marginTop: 22, padding: '14px 16px', borderRadius: 'var(--r-md)',
                background: 'rgba(16,185,129,0.09)', border: '1px solid rgba(16,185,129,0.26)',
              }}
            >
              <div className="row-between">
                <span style={{ fontWeight: 660 }}>Net pay</span>
                <span className="mono" style={{ fontWeight: 720, fontSize: '1.1rem', color: 'var(--ok-hi)' }}>
                  {money(p.net_cents)}
                </span>
              </div>
              {payment?.trace_number && (
                <div className="tiny dim" style={{ marginTop: 5 }}>
                  ACH trace {payment.trace_number} · effective {formatDate(payment.effective_date)}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* YTD */}
        <div className="stub__ytd">
          <div className="stub__section-title" style={{ border: 'none', padding: 0, margin: 0 }}>
            Year to date · {run.pay_date.slice(0, 4)}
          </div>
          <div className="stub__ytd-grid">
            <Ytd label="Gross" value={money(ytd.gross)} />
            <Ytd label="Federal" value={money(ytd.fedIncome)} />
            <Ytd label="Social Security" value={money(ytd.socialSecurity)} />
            <Ytd label="Medicare" value={money(ytd.medicare + ytd.addlMedicare)} />
            <Ytd label="State" value={money(ytd.stateIncome + ytd.sdi)} />
            <Ytd label="Deductions" value={money(ytd.pretax + ytd.posttax)} />
            <Ytd label="Net paid" value={money(ytd.net)} />
            <Ytd label="Hours" value={hours(ytd.hours)} />
          </div>
        </div>

        <div style={{ padding: '14px 30px', borderTop: '1px solid var(--line)' }}>
          <p className="tiny dim" style={{ lineHeight: 1.55 }}>
            This statement reflects withholding calculated with the IRS Publication 15-T percentage
            method using the Form W-4 on file. Keep it for your records — it is not a tax return.
            Questions about a specific line should go to your payroll administrator.
          </p>
        </div>
      </div>
    </div>
  );
}

const StubLine = ({ label, value }) => (
  <div className="stub__line">
    <span className="stub__line-label">{label}</span>
    <span className="stub__line-value">{value}</span>
  </div>
);

const Ytd = ({ label, value }) => (
  <div>
    <div className="stub__ytd-label">{label}</div>
    <div className="stub__ytd-value">{value}</div>
  </div>
);
