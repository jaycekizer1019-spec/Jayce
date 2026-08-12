import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { avatarGradient, initials, money, parseMoney, centsToInput, titleCase, tone } from '../lib/format.js';
import { IconAlert, IconCheck, IconInfo, IconX } from './Icons.jsx';

// ── avatar ─────────────────────────────────────────────────────────────────

export function Avatar({ name, seed, size = 'md', live = false }) {
  return (
    <div className={`avatar avatar--${size}`} style={{ background: avatarGradient(seed ?? name) }} title={name}>
      {initials(name)}
      {live && <span className="avatar__ring" />}
    </div>
  );
}

export function PersonCell({ name, seed, sub, size = 'sm', live }) {
  return (
    <div className="row gap-8">
      <Avatar name={name} seed={seed} size={size} live={live} />
      <div className="col" style={{ minWidth: 0 }}>
        <span className="truncate" style={{ fontWeight: 560 }}>{name}</span>
        {sub && <span className="tiny dim truncate">{sub}</span>}
      </div>
    </div>
  );
}

// ── badge ──────────────────────────────────────────────────────────────────

export function Badge({ children, variant, dot = false, live = false }) {
  return (
    <span className={`badge badge--${variant ?? 'neutral'}`}>
      {(dot || live) && <span className={`badge__dot${live ? ' badge__dot--live' : ''}`} />}
      {children}
    </span>
  );
}

export const StatusBadge = ({ status, live }) => (
  <Badge variant={tone(status)} dot live={live}>{titleCase(status)}</Badge>
);

// ── button ─────────────────────────────────────────────────────────────────

export function Button({
  children, variant = 'default', size, icon: Icon, loading = false,
  disabled, className = '', type = 'button', ...rest
}) {
  const classes = [
    'btn',
    variant !== 'default' && `btn--${variant}`,
    size && `btn--${size}`,
    className,
  ].filter(Boolean).join(' ');

  return (
    <button type={type} className={classes} disabled={disabled || loading} {...rest}>
      {loading ? <span className="btn__spinner" /> : Icon && <Icon size={size === 'sm' ? 14 : 16} />}
      {children}
    </button>
  );
}

// ── form controls ──────────────────────────────────────────────────────────

export function Field({ label, required, hint, error, children, className = '' }) {
  return (
    <div className={`field ${className}`}>
      {label && <label className={`label${required ? ' label--req' : ''}`}>{label}</label>}
      {children}
      {error ? <span className="error-text">{error}</span> : hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Input({ error, ...rest }) {
  return <input className="input" aria-invalid={error ? 'true' : undefined} {...rest} />;
}

export function Select({ children, ...rest }) {
  return <select className="select" {...rest}>{children}</select>;
}

export function Textarea(props) {
  return <textarea className="textarea" {...props} />;
}

/**
 * Money input that edits a dollar string but reports integer cents.
 * Keeps its own draft so typing "12." doesn't get clobbered mid-keystroke.
 */
export function MoneyInput({ valueCents, onChangeCents, ...rest }) {
  const [draft, setDraft] = useState(() => centsToInput(valueCents));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(centsToInput(valueCents));
  }, [valueCents, focused]);

  return (
    <div className="input-group">
      <span className="input-group__prefix">$</span>
      <input
        className="input input--money"
        inputMode="decimal"
        value={draft}
        onFocus={(e) => { setFocused(true); e.target.select(); }}
        onChange={(e) => {
          setDraft(e.target.value);
          onChangeCents(parseMoney(e.target.value));
        }}
        onBlur={() => { setFocused(false); setDraft(centsToInput(valueCents)); }}
        {...rest}
      />
    </div>
  );
}

export function Checkbox({ checked, onChange, label, hint }) {
  return (
    <label className="checkbox">
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="checkbox__box">
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="#05070f" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="m2 6.2 2.8 2.8L10 3.5" />
        </svg>
      </span>
      <span className="checkbox__text">
        {label}
        {hint && <div className="hint" style={{ marginTop: 2 }}>{hint}</div>}
      </span>
    </label>
  );
}

export function Switch({ checked, onChange, label }) {
  return (
    <label className="row gap-10" style={{ cursor: 'pointer' }}>
      <span className="switch" data-on={!!checked} onClick={() => onChange(!checked)} role="switch" aria-checked={!!checked} />
      {label && <span className="small">{label}</span>}
    </label>
  );
}

// ── layout bits ────────────────────────────────────────────────────────────

export function Card({ title, subtitle, actions, children, pad = true, className = '', footer }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card__head">
          <div style={{ minWidth: 0 }}>
            {title && <h3 className="card__title">{title}</h3>}
            {subtitle && <p className="tiny dim" style={{ marginTop: 2 }}>{subtitle}</p>}
          </div>
          {actions && <div className="row gap-8">{actions}</div>}
        </header>
      )}
      <div className={pad ? 'card__body' : ''}>{children}</div>
      {footer && <div className="card__foot">{footer}</div>}
    </section>
  );
}

export function Stat({ label, value, meta, accent = 'rgba(99,102,241,0.32)', icon: Icon, children }) {
  return (
    <div className="stat" style={{ '--stat-accent': accent }}>
      <div className="stat__label">
        {Icon && <Icon size={13} />}
        {label}
      </div>
      <div className="stat__value">{value}</div>
      {meta && <div className="stat__meta">{meta}</div>}
      {children}
    </div>
  );
}

export function Tabs({ tabs, value, onChange, variant = '' }) {
  return (
    <div className={`tabs ${variant}`} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          className="tab"
          role="tab"
          data-active={value === t.value}
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
        >
          {t.label}
          {t.count !== undefined && t.count > 0 && (
            <span className="badge badge--brand" style={{ marginLeft: 7, height: 17, fontSize: '0.64rem' }}>{t.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon: Icon = IconInfo, title, text, action }) {
  return (
    <div className="empty">
      <div className="empty__icon"><Icon size={26} /></div>
      <div className="empty__title">{title}</div>
      {text && <p className="empty__text">{text}</p>}
      {action}
    </div>
  );
}

export function Banner({ variant = 'info', icon: Icon, children }) {
  const Fallback = variant === 'bad' || variant === 'warn' ? IconAlert : IconInfo;
  const Chosen = Icon ?? Fallback;
  return (
    <div className={`banner banner--${variant}`}>
      <span className="banner__icon"><Chosen size={16} /></span>
      <div className="grow">{children}</div>
    </div>
  );
}

export function Meter({ value, max = 100, color }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className="meter">
      <div className="meter__fill" style={{ width: `${pct}%`, ...(color ? { background: color } : {}) }} />
    </div>
  );
}

export function Steps({ steps, current }) {
  return (
    <div className="steps">
      {steps.map((s, i) => {
        const state = i < current ? 'done' : i === current ? 'active' : 'todo';
        return (
          <div key={s} className="step" data-state={state} style={{ flex: i === steps.length - 1 ? '0 0 auto' : 1 }}>
            <span className="step__dot">{state === 'done' ? <IconCheck size={13} /> : i + 1}</span>
            <span className="step__label">{s}</span>
            {i < steps.length - 1 && <span className="step__bar" data-done={i < current} />}
          </div>
        );
      })}
    </div>
  );
}

export const KV = ({ k, v }) => (
  <div className="kv"><span className="kv__k">{k}</span><span className="kv__v">{v}</span></div>
);

// ── modal ──────────────────────────────────────────────────────────────────

export function Modal({ open, onClose, title, subtitle, children, footer, size = '' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${size ? `modal--${size}` : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal__head">
          <div>
            <h2 className="modal__title">{title}</h2>
            {subtitle && <p className="modal__sub">{subtitle}</p>}
          </div>
          <button className="btn btn--ghost btn--icon" onClick={onClose} aria-label="Close"><IconX size={17} /></button>
        </header>
        <div className="modal__body">{children}</div>
        {footer && <footer className="modal__foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function ConfirmModal({ open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', variant = 'danger', loading }) {
  return (
    <Modal
      open={open} onClose={onClose} title={title} size="narrow"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant={variant} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
        </>
      }
    >
      <p className="small muted" style={{ lineHeight: 1.6 }}>{message}</p>
    </Modal>
  );
}

// ── toasts ─────────────────────────────────────────────────────────────────

const ToastCtx = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const push = useCallback((toast) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { ...toast, id }]);
    setTimeout(() => dismiss(id), toast.duration ?? 4800);
  }, [dismiss]);

  const value = useMemo(() => ({
    success: (title, msg) => push({ variant: 'ok', title, msg }),
    error: (title, msg) => push({ variant: 'bad', title, msg, duration: 7000 }),
    info: (title, msg) => push({ variant: 'info', title, msg }),
    warn: (title, msg) => push({ variant: 'warn', title, msg }),
  }), [push]);

  const ICONS = { ok: IconCheck, bad: IconAlert, warn: IconAlert, info: IconInfo };
  const COLORS = { ok: 'var(--ok-hi)', bad: 'var(--bad-hi)', warn: 'var(--warn-hi)', info: 'var(--info)' };

  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="toast-stack">
        {toasts.map((t) => {
          const Icon = ICONS[t.variant] ?? IconInfo;
          return (
            <div key={t.id} className={`toast toast--${t.variant}`} role="status">
              <span className="toast__icon" style={{ color: COLORS[t.variant] }}><Icon size={17} /></span>
              <div className="grow">
                <div className="toast__title">{t.title}</div>
                {t.msg && <div className="toast__msg">{t.msg}</div>}
              </div>
              <button className="btn btn--ghost btn--icon btn--sm" onClick={() => dismiss(t.id)} aria-label="Dismiss">
                <IconX size={13} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>.');
  return ctx;
}

// ── loading ────────────────────────────────────────────────────────────────

export const Spinner = ({ size = 20 }) => (
  <div className="spinner" style={{ width: size, height: size }} />
);

export function LoadingBlock({ label = 'Loading…', height = 220 }) {
  return (
    <div className="center col gap-12" style={{ minHeight: height, color: 'var(--ink-3)' }}>
      <Spinner size={26} />
      <span className="small">{label}</span>
    </div>
  );
}

export const SkeletonRows = ({ rows = 5, height = 42 }) => (
  <div className="col gap-8">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="skeleton" style={{ height, opacity: 1 - i * 0.12 }} />
    ))}
  </div>
);

// ── money display ──────────────────────────────────────────────────────────

export const Money = ({ cents, className = '', bold }) => (
  <span className={`mono ${className}`} style={bold ? { fontWeight: 650 } : undefined}>{money(cents)}</span>
);
