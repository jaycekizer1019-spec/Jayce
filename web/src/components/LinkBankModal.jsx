import { useEffect, useState } from 'react';

import { Badge, Banner, Button, Field, Input, Modal, Select, Spinner, Tabs, useToast } from './UI.jsx';
import { BankGlyph } from './Visuals.jsx';
import { IconCheck, IconLock, IconShield } from './Icons.jsx';
import { Banking } from '../lib/api.js';
import { money } from '../lib/format.js';

/**
 * Two ways to attach a bank account:
 *   1. "Connect" — the Plaid-style widget flow. In sandbox this is simulated
 *      locally; with a real provider the same steps hit the live API.
 *   2. "Enter manually" — routing + account number, validated with the ABA
 *      checksum, then verified by micro-deposits.
 */
export default function LinkBankModal({
  open, onClose, onLinked, target, employeeId, employeeName,
}) {
  const toast = useToast();
  const [mode, setMode] = useState('connect');

  // connect flow
  const [step, setStep] = useState('institutions'); // institutions | credentials | accounts
  const [session, setSession] = useState(null);
  const [institution, setInstitution] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [publicToken, setPublicToken] = useState(null);
  const [chosenType, setChosenType] = useState('checking');
  const [busy, setBusy] = useState(false);

  // manual flow
  const [manual, setManual] = useState({
    institutionName: '', routingNumber: '', accountNumber: '', accountType: 'checking', nickname: '',
  });

  useEffect(() => {
    if (!open) return;
    setStep('institutions');
    setInstitution(null);
    setAccounts([]);
    setPublicToken(null);
    setMode('connect');

    Banking.linkSession()
      .then(setSession)
      .catch((err) => toast.error('Could not start the bank link', err.message));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const chooseInstitution = (inst) => {
    setInstitution(inst);
    setStep('credentials');
  };

  const submitCredentials = async () => {
    setBusy(true);
    // The sandbox has no real login; the exchange returns the accounts directly.
    try {
      const token = `public-sandbox-${Math.random().toString(36).slice(2)}`;
      setPublicToken(token);
      const result = await Banking.exchange({
        publicToken: token,
        institutionId: institution.id,
        // The provider returns checking at index 0 and savings at index 1.
        accountIndex: chosenType === 'savings' ? 1 : 0,
        target,
        employeeId,
      });
      const created = result.fundingAccount ?? result.bankAccount;
      toast.success('Bank connected', `${created.institution_name} ••${created.account_last4} is linked.`);
      onLinked(created);
    } catch (err) {
      toast.error('Could not connect', err.message);
    } finally {
      setBusy(false);
    }
  };

  const submitManual = async () => {
    setBusy(true);
    try {
      const result = await Banking.manual({
        target,
        employeeId,
        institutionName: manual.institutionName,
        nickname: manual.nickname || undefined,
        routingNumber: manual.routingNumber.replace(/\D/g, ''),
        accountNumber: manual.accountNumber.replace(/\D/g, ''),
        accountType: manual.accountType,
      });
      const created = result.fundingAccount ?? result.bankAccount;
      toast.success('Account added', 'Micro-deposits will confirm it within 1–2 business days.');
      setManual({ institutionName: '', routingNumber: '', accountNumber: '', accountType: 'checking', nickname: '' });
      onLinked(created);
    } catch (err) {
      toast.error('Could not add account', err.message);
    } finally {
      setBusy(false);
    }
  };

  const title = target === 'funding'
    ? 'Connect your business bank account'
    : `Link direct deposit${employeeName ? ` for ${employeeName}` : ''}`;

  const subtitle = target === 'funding'
    ? 'This is the account payroll is funded from — money leaves here on payday.'
    : 'Net pay will be deposited into this account by ACH.';

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle={subtitle} size="wide">
      <div className="col gap-18">
        <Tabs
          tabs={[
            { value: 'connect', label: 'Connect with your bank login' },
            { value: 'manual', label: 'Enter account numbers' },
          ]}
          value={mode}
          onChange={setMode}
        />

        {mode === 'connect' ? (
          <>
            {step === 'institutions' && (
              <div>
                <p className="small muted mb-16">Choose your institution to begin.</p>
                {!session ? (
                  <div className="center" style={{ minHeight: 180 }}><Spinner size={24} /></div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(158px, 1fr))', gap: 10 }}>
                    {(session.institutions ?? []).map((inst) => (
                      <button
                        key={inst.id}
                        className="card card--interactive card--tight row gap-10"
                        onClick={() => chooseInstitution(inst)}
                        style={{ textAlign: 'left' }}
                      >
                        <BankGlyph color={inst.color} size={30} />
                        <span className="small truncate" style={{ fontWeight: 570 }}>{inst.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {step === 'credentials' && institution && (
              <div className="col gap-16">
                <div className="row gap-12">
                  <BankGlyph color={institution.color} size={40} />
                  <div>
                    <div style={{ fontWeight: 620 }}>{institution.name}</div>
                    <div className="tiny dim">Routing {institution.routing}</div>
                  </div>
                </div>

                <Field label="Which account?">
                  <Select value={chosenType} onChange={(e) => setChosenType(e.target.value)}>
                    <option value="checking">{institution.name} Checking</option>
                    <option value="savings">{institution.name} Savings</option>
                  </Select>
                </Field>

                <Banner variant="info" icon={IconLock}>
                  <strong>Sandbox connection.</strong> No real credentials are requested or
                  transmitted — this simulates the bank-login handoff so you can see the whole
                  flow. With a live provider configured, this step opens the provider's own
                  secure widget and Aurum never sees the password.
                </Banner>

                <div className="row gap-8">
                  <Button variant="ghost" onClick={() => setStep('institutions')}>Back</Button>
                  <Button variant="primary" onClick={submitCredentials} loading={busy} className="grow">
                    Authorize {institution.name}
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="col gap-16">
            <Banner variant="info" icon={IconShield}>
              Only the last four digits of each number are stored. Manually added accounts start
              unverified and are confirmed by micro-deposits.
            </Banner>

            <div className="form-grid">
              <Field label="Bank name" required>
                <Input
                  value={manual.institutionName}
                  onChange={(e) => setManual((m) => ({ ...m, institutionName: e.target.value }))}
                  placeholder="Chase"
                />
              </Field>

              <Field label="Account type">
                <Select
                  value={manual.accountType}
                  onChange={(e) => setManual((m) => ({ ...m, accountType: e.target.value }))}
                >
                  <option value="checking">Checking</option>
                  <option value="savings">Savings</option>
                </Select>
              </Field>

              <Field label="Routing number" required hint="9 digits, validated with the ABA checksum.">
                <Input
                  value={manual.routingNumber}
                  onChange={(e) => setManual((m) => ({ ...m, routingNumber: e.target.value }))}
                  placeholder="021000021"
                  inputMode="numeric"
                  maxLength={11}
                />
              </Field>

              <Field label="Account number" required>
                <Input
                  value={manual.accountNumber}
                  onChange={(e) => setManual((m) => ({ ...m, accountNumber: e.target.value }))}
                  placeholder="000123456789"
                  inputMode="numeric"
                />
              </Field>

              {target === 'funding' && (
                <Field label="Nickname" className="span-2" hint="How this account appears in the app.">
                  <Input
                    value={manual.nickname}
                    onChange={(e) => setManual((m) => ({ ...m, nickname: e.target.value }))}
                    placeholder="Operating account"
                  />
                </Field>
              )}
            </div>

            <Button
              variant="primary"
              onClick={submitManual}
              loading={busy}
              disabled={!manual.institutionName || manual.routingNumber.replace(/\D/g, '').length !== 9 || !manual.accountNumber}
            >
              Add account
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
