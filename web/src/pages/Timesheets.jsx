import { useMemo, useState } from 'react';

import {
  Avatar, Badge, Button, Card, Checkbox, Empty, Field, Input, LoadingBlock, Modal,
  PersonCell, Select, Textarea, useToast,
} from '../components/UI.jsx';
import { IconCheck, IconClock, IconPlay, IconPause, IconPlus, IconTrash } from '../components/Icons.jsx';
import { useAsync, useTicker } from '../lib/useAsync.js';
import { Employees, Time } from '../lib/api.js';
import { addDays, elapsed, formatDate, formatTime, hours, money, titleCase, today } from '../lib/format.js';
import { useCan } from '../lib/auth.jsx';

const CATEGORY_TONE = { regular: 'neutral', pto: 'brand', sick: 'warn', holiday: 'info', unpaid: 'neutral' };

export default function TimesheetsPage() {
  const toast = useToast();
  const canEdit = useCan('manager');
  useTicker(30_000);

  const [from, setFrom] = useState(() => addDays(today(), -13));
  const [to, setTo] = useState(() => today());
  const [employeeId, setEmployeeId] = useState('');
  const [approvedFilter, setApprovedFilter] = useState('all');
  const [selected, setSelected] = useState(new Set());
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const { data: roster } = useAsync(() => Employees.list({ status: 'active' }), []);
  const { data: active, reload: reloadActive } = useAsync(() => Time.active(), []);
  const { data, loading, reload } = useAsync(
    () => Time.list({ from, to, employeeId, approved: approvedFilter === 'all' ? undefined : approvedFilter }),
    [from, to, employeeId, approvedFilter]
  );

  const entries = data?.entries ?? [];
  const summary = data?.summary;
  const employees = roster?.employees ?? [];
  const clockedInIds = new Set((active?.entries ?? []).map((e) => e.employee_id));

  const totals = useMemo(() => {
    const cost = entries.reduce(
      (s, e) => s + (e.pay_type === 'hourly' ? e.hours * e.pay_rate_cents : 0), 0
    );
    return { cost };
  }, [entries]);

  const toggle = (id) => setSelected((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const approveSelected = async () => {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      await Time.approve([...selected]);
      toast.success(`Approved ${selected.size} ${selected.size === 1 ? 'entry' : 'entries'}`);
      setSelected(new Set());
      reload();
    } catch (err) {
      toast.error('Could not approve', err.message);
    } finally {
      setBusy(false);
    }
  };

  const clockOut = async (id) => {
    try {
      await Time.clockOut({ employeeId: id, breakMinutes: 30 });
      toast.success('Clocked out');
      reloadActive();
      reload();
    } catch (err) {
      toast.error('Could not clock out', err.message);
    }
  };

  const clockIn = async (id) => {
    try {
      await Time.clockIn({ employeeId: id });
      toast.success('Clocked in');
      reloadActive();
      reload();
    } catch (err) {
      toast.error('Could not clock in', err.message);
    }
  };

  const remove = async (id) => {
    try {
      await Time.remove(id);
      reload();
    } catch (err) {
      toast.error('Could not delete', err.message);
    }
  };

  const unapproved = entries.filter((e) => !e.approved && !e.locked_run_id);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-head__title">Time tracking</h1>
          <p className="page-head__sub">
            Hours with date and time, bucketed into regular, overtime, and paid leave.
            Overtime is calculated per workweek, which is what the FLSA actually requires.
          </p>
        </div>
        {canEdit && <Button variant="primary" icon={IconPlus} onClick={() => setAdding(true)}>Log time</Button>}
      </div>

      {/* live board */}
      <Card
        className="mb-16"
        title="On the clock right now"
        subtitle={active?.entries?.length ? `${active.entries.length} working` : 'Nobody is clocked in'}
        pad={false}
      >
        <div style={{ padding: 12 }}>
          {(active?.entries ?? []).length === 0 ? (
            <div className="dim small" style={{ padding: '10px 4px' }}>
              No active shifts. Clock someone in from the roster below.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 10 }}>
              {active.entries.map((e) => (
                <div className="panel row gap-10" key={e.id}>
                  <Avatar name={`${e.preferred_name || e.first_name} ${e.last_name}`} seed={e.avatar_seed} size="sm" live />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="small truncate" style={{ fontWeight: 560 }}>
                      {e.preferred_name || e.first_name} {e.last_name}
                    </div>
                    <div className="tiny dim">Since {formatTime(e.clock_in)} · {elapsed(e.clock_in)}</div>
                  </div>
                  {canEdit && (
                    <Button size="sm" icon={IconPause} onClick={() => clockOut(e.employee_id)}>Out</Button>
                  )}
                </div>
              ))}
            </div>
          )}

          {canEdit && employees.length > 0 && (
            <div className="row gap-8 wrap" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
              <span className="tiny dim" style={{ alignSelf: 'center' }}>Quick clock-in:</span>
              {employees
                .filter((e) => e.pay_type === 'hourly' && !clockedInIds.has(e.id))
                .slice(0, 8)
                .map((e) => (
                  <button key={e.id} className="chip" onClick={() => clockIn(e.id)}>
                    <IconPlay size={11} />
                    {e.display_name}
                  </button>
                ))}
            </div>
          )}
        </div>
      </Card>

      {/* filters + summary */}
      <Card pad={false} className="mb-16">
        <div className="card__head" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="row gap-8 wrap">
            <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 158 }} /></Field>
            <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 158 }} /></Field>
            <Field label="Employee">
              <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} style={{ width: 180 }}>
                <option value="">Everyone</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.display_name}</option>)}
              </Select>
            </Field>
            <Field label="Approval">
              <Select value={approvedFilter} onChange={(e) => setApprovedFilter(e.target.value)} style={{ width: 150 }}>
                <option value="all">All entries</option>
                <option value="false">Unapproved</option>
                <option value="true">Approved</option>
              </Select>
            </Field>
          </div>

          <div className="row gap-16 wrap">
            {summary && (
              <>
                <div className="text-right">
                  <div className="eyebrow">Total hours</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 680 }} className="num">{hours(summary.totalHours)}</div>
                </div>
                <div className="text-right">
                  <div className="eyebrow">Est. wage cost</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 680 }} className="num">{money(totals.cost)}</div>
                </div>
              </>
            )}
            {canEdit && unapproved.length > 0 && (
              <Button
                variant={selected.size ? 'ok' : 'default'}
                icon={IconCheck}
                loading={busy}
                onClick={selected.size ? approveSelected : () => setSelected(new Set(unapproved.map((e) => e.id)))}
              >
                {selected.size ? `Approve ${selected.size}` : `Select ${unapproved.length} unapproved`}
              </Button>
            )}
          </div>
        </div>

        {loading ? (
          <LoadingBlock label="Loading time entries…" />
        ) : entries.length === 0 ? (
          <Empty
            icon={IconClock}
            title="No time entries"
            text="Nothing was logged in this date range."
            action={canEdit ? <Button variant="primary" icon={IconPlus} onClick={() => setAdding(true)}>Log time</Button> : null}
          />
        ) : (
          <div className="table-wrap" style={{ maxHeight: '60vh' }}>
            <table className="table">
              <thead>
                <tr>
                  {canEdit && <th style={{ width: 36 }} />}
                  <th>Employee</th>
                  <th>Date</th>
                  <th>In</th>
                  <th>Out</th>
                  <th className="right">Break</th>
                  <th className="right">Hours</th>
                  <th>Category</th>
                  <th className="right">Cost</th>
                  <th>State</th>
                  {canEdit && <th />}
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => {
                  const name = `${e.preferred_name || e.first_name} ${e.last_name}`;
                  const cost = e.pay_type === 'hourly' ? Math.round(e.hours * e.pay_rate_cents) : 0;
                  return (
                    <tr key={e.id}>
                      {canEdit && (
                        <td>
                          {!e.locked_run_id && !e.approved && (
                            <input
                              type="checkbox"
                              checked={selected.has(e.id)}
                              onChange={() => toggle(e.id)}
                              aria-label={`Select entry for ${name}`}
                            />
                          )}
                        </td>
                      )}
                      <td><PersonCell name={name} seed={e.avatar_seed} size="xs" /></td>
                      <td className="small">{formatDate(e.work_date, { weekday: 'short', month: 'short', day: 'numeric' })}</td>
                      <td className="small muted">{e.clock_in ? formatTime(e.clock_in) : '—'}</td>
                      <td className="small muted">{e.clock_out ? formatTime(e.clock_out) : <Badge variant="ok" live>Active</Badge>}</td>
                      <td className="money dim">{e.break_minutes ? `${e.break_minutes}m` : '—'}</td>
                      <td className="money" style={{ fontWeight: 620 }}>{e.hours.toFixed(2)}</td>
                      <td><Badge variant={CATEGORY_TONE[e.category]}>{titleCase(e.category)}</Badge></td>
                      <td className="money dim">{cost ? money(cost) : '—'}</td>
                      <td>
                        {e.locked_run_id
                          ? <Badge variant="neutral">Locked</Badge>
                          : e.approved
                            ? <Badge variant="ok" dot>Approved</Badge>
                            : <Badge variant="warn">Pending</Badge>}
                      </td>
                      {canEdit && (
                        <td className="right">
                          {!e.locked_run_id && (
                            <button className="btn btn--ghost btn--icon btn--sm" onClick={() => remove(e.id)} aria-label="Delete">
                              <IconTrash size={13} />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <LogTimeModal
        open={adding}
        onClose={() => setAdding(false)}
        employees={employees}
        onSaved={() => { setAdding(false); reload(); toast.success('Time logged'); }}
      />
    </div>
  );
}

// ── log time modal ─────────────────────────────────────────────────────────

function LogTimeModal({ open, onClose, employees, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    employeeId: '', workDate: today(), startTime: '09:00', endTime: '17:00',
    breakMinutes: 30, category: 'regular', note: '', approved: true,
  });
  const [busy, setBusy] = useState(false);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const setInput = (key) => (e) => set(key)(e.target.value);

  const isLeave = form.category !== 'regular';

  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        employeeId: form.employeeId,
        workDate: form.workDate,
        breakMinutes: Number(form.breakMinutes) || 0,
        category: form.category,
        note: form.note || null,
        approved: form.approved,
      };

      if (isLeave) {
        // Leave is entered as a flat number of hours, not a clock pair.
        payload.hours = Number(form.hoursOverride ?? 8);
      } else {
        payload.clockIn = new Date(`${form.workDate}T${form.startTime}`).toISOString();
        payload.clockOut = new Date(`${form.workDate}T${form.endTime}`).toISOString();
      }

      await Time.create(payload);
      onSaved();
    } catch (err) {
      toast.error('Could not log time', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Log time"
      subtitle="Record hours worked, or paid leave."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!form.employeeId}>Save entry</Button>
        </>
      }
    >
      <div className="col gap-16">
        <Field label="Employee" required>
          <Select value={form.employeeId} onChange={setInput('employeeId')}>
            <option value="">Choose an employee…</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.display_name}</option>)}
          </Select>
        </Field>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <Field label="Date" required>
            <Input type="date" value={form.workDate} onChange={setInput('workDate')} />
          </Field>
          <Field label="Category">
            <Select value={form.category} onChange={setInput('category')}>
              <option value="regular">Regular hours</option>
              <option value="pto">PTO</option>
              <option value="sick">Sick leave</option>
              <option value="holiday">Holiday</option>
              <option value="unpaid">Unpaid</option>
            </Select>
          </Field>
        </div>

        {isLeave ? (
          <Field label="Hours" hint="Paid leave never counts toward overtime.">
            <Input
              type="number" min="0" max="24" step="0.25"
              value={form.hoursOverride ?? 8}
              onChange={(e) => set('hoursOverride')(e.target.value)}
            />
          </Field>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
            <Field label="Clock in"><Input type="time" value={form.startTime} onChange={setInput('startTime')} /></Field>
            <Field label="Clock out"><Input type="time" value={form.endTime} onChange={setInput('endTime')} /></Field>
            <Field label="Break (min)">
              <Input type="number" min="0" max="480" value={form.breakMinutes} onChange={setInput('breakMinutes')} />
            </Field>
          </div>
        )}

        <Field label="Note">
          <Textarea value={form.note} onChange={setInput('note')} placeholder="Optional context for this entry" />
        </Field>

        <Checkbox checked={form.approved} onChange={set('approved')} label="Mark as approved" />
      </div>
    </Modal>
  );
}
