import { useState } from 'react';
import { BrandMark, CheckArt, CircuitField } from '../components/Visuals.jsx';
import { Button, Field, Input, Banner } from '../components/UI.jsx';
import { IconBank, IconCalendar, IconShield, IconZap } from '../components/Icons.jsx';
import { useAuth } from '../lib/auth.jsx';

const FEATURES = [
  {
    icon: IconZap,
    title: 'Withholding that follows the rules',
    text: 'IRS Publication 15-T percentage method, FICA wage bases, and per-state schedules — recalculated every run.',
  },
  {
    icon: IconCalendar,
    title: 'Schedule feeds payroll',
    text: 'Shifts become time entries, approved PTO becomes paid hours. No re-keying between systems.',
  },
  {
    icon: IconBank,
    title: 'Direct deposit built in',
    text: 'Link a funding account, batch ACH credits to your team, and track every payment through settlement.',
  },
  {
    icon: IconShield,
    title: 'Auditable by design',
    text: 'Approved runs lock their timesheets, and every money-moving action is written to an audit log.',
  },
];

export default function LoginPage() {
  const { login, bootstrap, needsBootstrap } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (needsBootstrap) {
        await bootstrap({ email, password, fullName });
      } else {
        await login(email, password);
      }
    } catch (err) {
      setError(err.message ?? 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <section className="auth__showcase">
        <CircuitField />

        <div style={{ position: 'relative' }}>
          <div className="row gap-12">
            <div className="brand__mark" style={{ width: 40, height: 40 }}><BrandMark size={25} /></div>
            <div className="col" style={{ lineHeight: 1.15 }}>
              <span style={{ fontSize: '1.16rem', fontWeight: 730, letterSpacing: '-0.03em' }}>Aurum</span>
              <span className="brand__tag">Payroll Platform</span>
            </div>
          </div>

          <h1 style={{ marginTop: 34, fontSize: '2.1rem', lineHeight: 1.1, letterSpacing: '-0.042em', maxWidth: 460 }}>
            Run payroll,{' '}
            <span className="gradient-text">pay your people</span>, and keep the schedule straight.
          </h1>
          <p className="muted" style={{ marginTop: 14, maxWidth: 430, lineHeight: 1.65 }}>
            One system for employee records, tax withholding, shift scheduling, and ACH
            direct deposit — with the arithmetic done in integer cents and checked by tests.
          </p>
        </div>

        <div style={{ position: 'relative', margin: '28px 0' }}>
          <CheckArt width={340} />
        </div>

        <div style={{ position: 'relative' }}>
          {FEATURES.map((f) => (
            <div className="auth__feature" key={f.title}>
              <div className="auth__feature-icon"><f.icon size={17} /></div>
              <div>
                <div className="auth__feature-title">{f.title}</div>
                <div className="auth__feature-text">{f.text}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="auth__form-side">
        <div className="auth__form animate-in">
          <div className="row gap-10 mb-24" style={{ display: 'none' }}>
            <div className="brand__mark"><BrandMark /></div>
          </div>

          <span className="eyebrow">{needsBootstrap ? 'First-time setup' : 'Welcome back'}</span>
          <h2 style={{ fontSize: '1.65rem', marginTop: 8, letterSpacing: '-0.035em' }}>
            {needsBootstrap ? 'Create your owner account' : 'Sign in to Aurum'}
          </h2>
          <p className="small muted" style={{ marginTop: 7, lineHeight: 1.6 }}>
            {needsBootstrap
              ? 'This is the first account on this install, so it gets the owner role. You can invite the rest of your team from Settings.'
              : 'Enter your credentials to reach your payroll workspace.'}
          </p>

          <form onSubmit={submit} className="col gap-16" style={{ marginTop: 26 }}>
            {error && <Banner variant="bad">{error}</Banner>}

            {needsBootstrap && (
              <Field label="Full name" required>
                <Input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Avery Quinn"
                  autoComplete="name"
                  required
                />
              </Field>
            )}

            <Field label="Work email" required>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
                required
              />
            </Field>

            <Field
              label="Password"
              required
              hint={needsBootstrap ? 'At least 8 characters.' : undefined}
            >
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete={needsBootstrap ? 'new-password' : 'current-password'}
                required
                minLength={8}
              />
            </Field>

            <Button type="submit" variant="primary" size="lg" loading={busy} className="btn--block">
              {needsBootstrap ? 'Create account & continue' : 'Sign in'}
            </Button>
          </form>

          {!needsBootstrap && (
            <div className="panel" style={{ marginTop: 22 }}>
              <div className="eyebrow" style={{ marginBottom: 7 }}>Demo credentials</div>
              <div className="mono small" style={{ lineHeight: 1.7 }}>
                admin@aurumpayroll.test
                <br />
                aurum1234
              </div>
              <p className="hint" style={{ marginTop: 8 }}>
                Seeded by <code>npm run seed</code>. Change these before deploying anywhere real.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
