import { useState } from 'react';

import {
  Badge, Banner, Button, Card, ConfirmModal, Empty, KV, LoadingBlock, Money,
  PersonCell, Select, StatusBadge, Tabs, useToast,
} from '../components/UI.jsx';
import { BankGlyph, CheckArt } from '../components/Visuals.jsx';
import LinkBankModal from '../components/LinkBankModal.jsx';
import {
  IconBank, IconCheck, IconLink, IconLock, IconRefresh, IconShield, IconTrash,
} from '../components/Icons.jsx';
import { useAsync } from '../lib/useAsync.js';
import { Banking } from '../lib/api.js';
import { formatDate, formatDateTime, money, moneyWhole, titleCase } from '../lib/format.js';
import { useCan } from '../lib/auth.jsx';

export default function BankingPage() {
  const toast = useToast();
  const canAdmin = useCan('admin');

  const [linking, setLinking] = useState(false);
  const [tab, setTab] = useState('accounts');
  const [busy, setBusy] = useState(false);
  const [disconnecting, setDisconnecting] = useState(null);

  const { data: provider } = useAsync(() => Banking.provider(), []);
  const { data: fundingData, reload: reloadFunding } = useAsync(() => Banking.funding(), []);
  const { data: paymentsData, reload: reloadPayments } = useAsync(() => Banking.payments({ limit: 100 }), []);

  const accounts = fundingData?.accounts ?? [];
  const payments = paymentsData?.payments ?? [];
  const active = accounts.filter((a) => a.status !== 'disconnected');
  const totalBalance = active.reduce((s, a) => s + a.balance_cents, 0);

  const inFlight = payments.filter((p) => ['queued', 'submitted', 'in_transit'].includes(p.status));

  const refresh = async (id) => {
    setBusy(true);
    try {
      await Banking.refresh(id);
      toast.success('Balance refreshed');
      reloadFunding();
    } catch (err) {
      toast.error('Could not refresh', err.message);
    } finally {
      setBusy(false);
    }
  };

  const setPrimary = async (id) => {
    try {
      await Banking.setPrimary(id);
      toast.success('Primary account updated');
      reloadFunding();
    } catch (err) {
      toast.error('Could not update', err.message);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      await Banking.disconnect(disconnecting);
      toast.success('Account disconnected');
      setDisconnecting(null);
      reloadFunding();
    } catch (err) {
      toast.error('Could not disconnect', err.message);
    } finally {
      setBusy(false);
    }
  };

  const sync = async () => {
    setBusy(true);
    try {
      const result = await Banking.sync();
      toast.success('Payment status refreshed', `${result.changed} of ${result.checked} payments advanced.`);
      reloadPayments();
    } catch (err) {
      toast.error('Could not sync', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-head__title">Banking</h1>
          <p className="page-head__sub">
            Connect the account payroll draws from, and track every ACH credit from submission
            through settlement.
          </p>
        </div>
        {canAdmin && (
          <Button variant="primary" icon={IconLink} onClick={() => setLinking(true)}>
            Connect bank account
          </Button>
        )}
      </div>

      {provider && (
        <div className="mb-16">
          <Banner variant={provider.live ? 'ok' : 'warn'} icon={provider.live ? IconShield : IconLock}>
            <strong>{provider.live ? 'Live ACH provider connected.' : 'Sandbox mode.'}</strong>{' '}
            {provider.notice}
            {!provider.live && (
              <>
                {' '}To originate real payments, set <code>BANK_PROVIDER=ach</code> plus your
                processor's API credentials, and complete their originator underwriting first.
              </>
            )}
          </Banner>
        </div>
      )}

      <div className="stat-grid mb-16">
        <div className="stat" style={{ '--stat-accent': 'rgba(16,185,129,0.34)' }}>
          <div className="stat__label"><IconBank size={13} />Available balance</div>
          <div className="stat__value">{moneyWhole(totalBalance)}</div>
          <div className="stat__meta">{active.length} connected {active.length === 1 ? 'account' : 'accounts'}</div>
        </div>
        <div className="stat" style={{ '--stat-accent': 'rgba(56,189,248,0.34)' }}>
          <div className="stat__label">In flight</div>
          <div className="stat__value">{moneyWhole(inFlight.reduce((s, p) => s + p.amount_cents, 0))}</div>
          <div className="stat__meta">{inFlight.length} payment{inFlight.length === 1 ? '' : 's'} settling</div>
        </div>
        <div className="stat" style={{ '--stat-accent': 'rgba(99,102,241,0.34)' }}>
          <div className="stat__label">Settled (last 100)</div>
          <div className="stat__value">
            {moneyWhole(payments.filter((p) => p.status === 'settled').reduce((s, p) => s + p.amount_cents, 0))}
          </div>
          <div className="stat__meta">{payments.filter((p) => p.status === 'settled').length} payments</div>
        </div>
        <div className="stat" style={{ '--stat-accent': 'rgba(244,63,94,0.3)' }}>
          <div className="stat__label">Returned</div>
          <div className="stat__value">
            {payments.filter((p) => ['returned', 'failed'].includes(p.status)).length}
          </div>
          <div className="stat__meta">Need manual re-issue</div>
        </div>
      </div>

      <div className="mb-16">
        <Tabs
          tabs={[
            { value: 'accounts', label: 'Funding accounts' },
            { value: 'payments', label: `Payment history (${payments.length})` },
          ]}
          value={tab}
          onChange={setTab}
          variant="tabs--line"
        />
      </div>

      {tab === 'accounts' ? (
        <div className="grid grid--sidebar">
          <Card title="Connected accounts" subtitle="Payroll is funded from the primary account" pad={false}>
            {accounts.length === 0 ? (
              <div className="empty">
                <CheckArt width={260} />
                <div className="empty__title" style={{ marginTop: 12 }}>No bank connected</div>
                <p className="empty__text">
                  Connect a business checking account to pay employees by direct deposit.
                  Until then, runs can still be calculated and paid by paper check.
                </p>
                {canAdmin && <Button variant="primary" icon={IconLink} onClick={() => setLinking(true)}>Connect an account</Button>}
              </div>
            ) : (
              <div style={{ padding: 12 }}>
                {accounts.map((a) => (
                  <div className="list-row" key={a.id}>
                    <BankGlyph size={42} />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row gap-8 wrap">
                        <span style={{ fontWeight: 590 }}>{a.nickname ?? a.institution_name}</span>
                        {a.is_primary === 1 && <Badge variant="brand">Primary</Badge>}
                        <StatusBadge status={a.status} />
                      </div>
                      <div className="tiny dim">
                        {a.institution_name} · {titleCase(a.account_type)} ••{a.account_last4} · routing ••{a.routing_last4}
                        {a.connected_at && ` · linked ${formatDate(a.connected_at)}`}
                      </div>
                    </div>

                    <div className="text-right" style={{ marginRight: 8 }}>
                      <div className="eyebrow">Balance</div>
                      <div className="mono" style={{ fontWeight: 640 }}>{money(a.balance_cents)}</div>
                    </div>

                    {canAdmin && a.status !== 'disconnected' && (
                      <div className="row gap-6">
                        {a.connected && (
                          <Button size="sm" icon={IconRefresh} loading={busy} onClick={() => refresh(a.id)} aria-label="Refresh balance" />
                        )}
                        {!a.is_primary && (
                          <Button size="sm" icon={IconCheck} onClick={() => setPrimary(a.id)}>Make primary</Button>
                        )}
                        <Button size="sm" variant="ghost" icon={IconTrash} onClick={() => setDisconnecting(a.id)} aria-label="Disconnect" />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="col gap-16">
            <Card title="How money moves">
              <div className="col gap-12 small muted" style={{ lineHeight: 1.65 }}>
                <div className="timeline">
                  {[
                    ['Approve the run', 'Locks timesheets and freezes the calculated amounts.'],
                    ['Pre-flight check', 'Confirms funding balance, verified accounts, and who needs a paper check.'],
                    ['Submit the batch', 'One ACH credit per employee, originated from your funding account.'],
                    ['Settlement', 'Credits post in 1–2 business days; returns come back with a NACHA reason code.'],
                  ].map(([title, text]) => (
                    <div className="timeline__item" key={title}>
                      <span className="timeline__dot" />
                      <div style={{ fontWeight: 590, color: 'var(--ink)' }}>{title}</div>
                      <div className="tiny dim" style={{ marginTop: 2 }}>{text}</div>
                    </div>
                  ))}
                </div>
              </div>
            </Card>

            <Card title="Going live">
              <p className="small muted" style={{ lineHeight: 1.65 }}>
                Originating ACH credits requires an agreement with a licensed originator or
                BaaS partner, underwriting approval, and signed NACHA authorization from every
                employee you credit.
              </p>
              <p className="small muted" style={{ lineHeight: 1.65, marginTop: 10 }}>
                The provider interface lives in <code>server/src/services/bank/</code>. Fill in{' '}
                <code>achProvider.js</code> with your processor's endpoints and everything else
                in the app works unchanged.
              </p>
            </Card>
          </div>
        </div>
      ) : (
        <Card
          title="Payment history"
          subtitle="Every ACH credit and paper check issued"
          actions={inFlight.length > 0 && <Button size="sm" icon={IconRefresh} loading={busy} onClick={sync}>Refresh status</Button>}
          pad={false}
        >
          {payments.length === 0 ? (
            <Empty icon={IconBank} title="No payments yet" text="Payments appear here once you fund a pay run." />
          ) : (
            <div className="table-wrap" style={{ maxHeight: '62vh' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Employee</th><th>Pay run</th><th>Destination</th><th>Method</th>
                    <th className="right">Amount</th><th>Trace</th><th>Effective</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td><PersonCell name={p.display_name} seed={p.avatar_seed} size="xs" /></td>
                      <td className="small muted">{p.pay_date ? formatDate(p.pay_date) : '—'}</td>
                      <td className="small muted">
                        {p.institution_name ? `${p.institution_name} ••${p.account_last4}` : '—'}
                      </td>
                      <td>
                        <Badge variant={p.method === 'ach' ? 'info' : 'neutral'}>
                          {p.method === 'ach' ? 'ACH' : titleCase(p.method)}
                        </Badge>
                      </td>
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
          )}
        </Card>
      )}

      <LinkBankModal
        open={linking}
        onClose={() => setLinking(false)}
        target="funding"
        onLinked={() => { setLinking(false); reloadFunding(); }}
      />

      <ConfirmModal
        open={Boolean(disconnecting)}
        onClose={() => setDisconnecting(null)}
        onConfirm={disconnect}
        loading={busy}
        title="Disconnect this account?"
        message="Payroll can no longer be funded from it. Payments already in flight must settle before it can be disconnected."
        confirmLabel="Disconnect"
      />
    </div>
  );
}
