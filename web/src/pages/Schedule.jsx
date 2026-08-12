import { useEffect, useMemo, useState } from 'react';

import {
  Avatar, Badge, Button, Card, Checkbox, ConfirmModal, Empty, Field, Input,
  LoadingBlock, Modal, Select, Tabs, Textarea, useToast,
} from '../components/UI.jsx';
import {
  IconCalendar, IconCheck, IconChevronLeft, IconChevronRight,
  IconClock, IconPlus, IconSend, IconTrash, IconX,
} from '../components/Icons.jsx';
import { useAsync } from '../lib/useAsync.js';
import { Employees, Schedule } from '../lib/api.js';
import {
  formatDate, formatTime, hours, money, startOfWeek, titleCase, toDateKey, toLocalInput,
} from '../lib/format.js';
import { useCan } from '../lib/auth.jsx';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHIFT_COLORS = ['#6366f1', '#06b6d4', '#f59e0b', '#ec4899', '#10b981', '#8b5cf6', '#ef4444'];

export default function SchedulePage() {
  const toast = useToast();
  const canEdit = useCan('manager');

  const [view, setView] = useState('month');
  const [cursor, setCursor] = useState(() => new Date());
  const [department, setDepartment] = useState('all');
  const [editing, setEditing] = useState(null);   // shift object or {startsAt} for new
  const [showTimeOff, setShowTimeOff] = useState(false);

  const range = useMemo(() => computeRange(cursor, view), [cursor, view]);

  const { data, loading, reload } = useAsync(
    () => Schedule.calendar({ from: range.from.toISOString(), to: range.to.toISOString() }),
    [range.from.getTime(), range.to.getTime()]
  );
  const { data: roster } = useAsync(() => Employees.list({ status: 'active' }), []);
  const { data: timeOff, reload: reloadTimeOff } = useAsync(() => Schedule.timeOff({ status: 'pending' }), []);

  const employees = roster?.employees ?? [];
  const shifts = (data?.shifts ?? []).filter(
    (s) => department === 'all' || s.department === department
  );
  const pending = timeOff?.requests ?? [];

  const stats = useMemo(() => {
    const total = shifts.reduce((s, x) => s + x.hours, 0);
    const cost = shifts.reduce((s, x) => s + (x.estimated_cost_cents ?? 0), 0);
    const open = shifts.filter((s) => !s.employee_id).length;
    return { total, cost, open, count: shifts.length };
  }, [shifts]);

  const move = (delta) => {
    const next = new Date(cursor);
    if (view === 'month') next.setMonth(next.getMonth() + delta);
    else next.setDate(next.getDate() + delta * 7);
    setCursor(next);
  };

  const publish = async () => {
    try {
      const result = await Schedule.publish({ from: range.from.toISOString(), to: range.to.toISOString() });
      toast.success(`Published ${result.published} shifts`, 'The team can see this schedule now.');
      reload();
    } catch (err) {
      toast.error('Could not publish', err.message);
    }
  };

  const convert = async () => {
    try {
      const result = await Schedule.convertToTime({ from: range.from.toISOString(), to: range.to.toISOString() });
      toast.success(
        `Created ${result.created} time entries`,
        `Scanned ${result.scanned} shifts. These now flow into payroll.`
      );
      reload();
    } catch (err) {
      toast.error('Could not convert shifts', err.message);
    }
  };

  const departments = [...new Set(employees.map((e) => e.department).filter(Boolean))];

  return (
    <div className="page page--wide">
      <div className="page-head">
        <div>
          <h1 className="page-head__title">Schedule</h1>
          <p className="page-head__sub">
            Build the shift calendar, approve time off, then push completed shifts into
            timesheets so they land in the next pay run.
          </p>
        </div>

        <div className="row gap-8 wrap">
          {canEdit && (
            <>
              <Button icon={IconSend} onClick={publish}>Publish window</Button>
              <Button icon={IconClock} onClick={convert}>Shifts → timesheets</Button>
              <Button variant="primary" icon={IconPlus} onClick={() => setEditing({ startsAt: defaultStart() })}>
                New shift
              </Button>
            </>
          )}
        </div>
      </div>

      {pending.length > 0 && (
        <div className="banner banner--warn mb-16">
          <span className="banner__icon"><IconCalendar size={16} /></span>
          <div className="grow">
            <strong>{pending.length} time-off {pending.length === 1 ? 'request needs' : 'requests need'} a decision.</strong>
          </div>
          <Button size="sm" onClick={() => setShowTimeOff(true)}>Review</Button>
        </div>
      )}

      {/* toolbar */}
      <Card pad={false} className="mb-16">
        <div className="card__head" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="row gap-8">
            <Button size="sm" icon={IconChevronLeft} onClick={() => move(-1)} aria-label="Previous" />
            <Button size="sm" onClick={() => setCursor(new Date())}>Today</Button>
            <Button size="sm" icon={IconChevronRight} onClick={() => move(1)} aria-label="Next" />
            <h2 style={{ fontSize: '1.05rem', marginLeft: 8 }}>{range.label}</h2>
          </div>

          <div className="row gap-10 wrap">
            <Select value={department} onChange={(e) => setDepartment(e.target.value)} style={{ width: 165 }}>
              <option value="all">All departments</option>
              {departments.map((d) => <option key={d} value={d}>{d}</option>)}
            </Select>

            <Tabs
              tabs={[{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }]}
              value={view}
              onChange={setView}
            />
          </div>
        </div>

        <div className="row gap-24 wrap" style={{ padding: '12px 20px', borderBottom: '1px solid var(--line)' }}>
          <Stat label="Shifts" value={stats.count} />
          <Stat label="Scheduled hours" value={hours(stats.total)} />
          <Stat label="Est. labor cost" value={money(stats.cost)} />
          <Stat label="Open shifts" value={stats.open} tone={stats.open > 0 ? 'warn' : undefined} />

          <div className="grow" />
          <div className="cal__legend">
            <span className="cal__legend-item"><span className="cal__legend-swatch" style={{ background: '#6366f1' }} />Shift</span>
            <span className="cal__legend-item"><span className="cal__legend-swatch" style={{ background: '#f59e0b' }} />Time off</span>
            <span className="cal__legend-item"><span className="cal__legend-swatch" style={{ background: '#10b981' }} />Pay date</span>
            <span className="cal__legend-item"><span className="cal__legend-swatch" style={{ background: '#64748b' }} />Open</span>
          </div>
        </div>

        {loading ? (
          <LoadingBlock label="Loading calendar…" height={420} />
        ) : view === 'month' ? (
          <MonthView
            cursor={cursor}
            shifts={shifts}
            timeOff={data?.timeOff ?? []}
            payRuns={data?.payRuns ?? []}
            canEdit={canEdit}
            onSelect={setEditing}
            onCreate={(dateKey) => setEditing({ startsAt: `${dateKey}T09:00` })}
          />
        ) : (
          <WeekView
            cursor={cursor}
            shifts={shifts}
            canEdit={canEdit}
            onSelect={setEditing}
            onCreate={(iso) => setEditing({ startsAt: iso })}
          />
        )}
      </Card>

      <ShiftModal
        shift={editing}
        employees={employees}
        canEdit={canEdit}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); reload(); }}
      />

      <TimeOffModal
        open={showTimeOff}
        onClose={() => setShowTimeOff(false)}
        onChanged={() => { reloadTimeOff(); reload(); }}
        employees={employees}
        canEdit={canEdit}
      />
    </div>
  );
}

const Stat = ({ label, value, tone }) => (
  <div>
    <div className="eyebrow">{label}</div>
    <div
      className="num"
      style={{ fontSize: '1.06rem', fontWeight: 670, marginTop: 2, color: tone === 'warn' ? 'var(--warn-hi)' : undefined }}
    >
      {value}
    </div>
  </div>
);

// ── month view ─────────────────────────────────────────────────────────────

function MonthView({ cursor, shifts, timeOff, payRuns, canEdit, onSelect, onCreate }) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const gridStart = startOfWeek(first, 0);
  const todayKey = toDateKey(new Date());

  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart);
    d.setDate(d.getDate() + i);
    return d;
  });

  // Bucket everything by day once, rather than filtering inside the render loop.
  const byDay = useMemo(() => {
    const map = new Map();
    const push = (key, item) => {
      if (!map.has(key)) map.set(key, { shifts: [], timeOff: [], pay: [] });
      map.get(key)[item.bucket].push(item.value);
    };

    for (const s of shifts) push(toDateKey(new Date(s.starts_at)), { bucket: 'shifts', value: s });

    for (const t of timeOff) {
      const start = new Date(`${t.start_date}T12:00:00`);
      const end = new Date(`${t.end_date}T12:00:00`);
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        push(toDateKey(d), { bucket: 'timeOff', value: t });
      }
    }

    for (const p of payRuns) push(p.pay_date, { bucket: 'pay', value: p });
    return map;
  }, [shifts, timeOff, payRuns]);

  return (
    <div className="cal" style={{ border: 'none', borderRadius: 0 }}>
      <div className="cal__head">
        {DOW.map((d) => <div className="cal__dow" key={d}>{d}</div>)}
      </div>

      <div className="cal__grid">
        {cells.map((d) => {
          const key = toDateKey(d);
          const day = byDay.get(key) ?? { shifts: [], timeOff: [], pay: [] };
          const outside = d.getMonth() !== cursor.getMonth();
          const weekend = d.getDay() === 0 || d.getDay() === 6;
          const events = [...day.pay, ...day.timeOff, ...day.shifts];
          const visible = day.shifts.slice(0, Math.max(0, 3 - day.pay.length - Math.min(day.timeOff.length, 2)));

          return (
            <div
              key={key}
              className="cal__cell"
              data-outside={outside}
              data-today={key === todayKey}
              data-weekend={weekend}
            >
              <div className="cal__cell-head">
                <span className="cal__daynum">{d.getDate()}</span>
                {canEdit && (
                  <button className="cal__add" onClick={() => onCreate(key)} aria-label={`Add shift on ${key}`}>
                    <IconPlus size={13} />
                  </button>
                )}
              </div>

              <div className="cal__events">
                {day.pay.map((p) => (
                  <div className="cal__event cal__event--pay" key={p.id} title={`${p.label} — ${money(p.total_net_cents)}`}>
                    <span className="cal__event__name">Payday · {money(p.total_net_cents)}</span>
                  </div>
                ))}

                {day.timeOff.slice(0, 2).map((t) => (
                  <div className="cal__event cal__event--pto" key={`${t.id}-${key}`} title={`${t.first_name} ${t.last_name} — ${t.kind}`}>
                    <span className="cal__event__name">
                      {t.preferred_name || t.first_name} · {titleCase(t.kind)}
                      {t.status === 'pending' && ' (pending)'}
                    </span>
                  </div>
                ))}

                {visible.map((s) => (
                  <button
                    key={s.id}
                    className={`cal__event${s.employee_id ? '' : ' cal__event--open'}`}
                    style={{ '--event-color': s.color ?? '#6366f1' }}
                    onClick={() => onSelect(s)}
                    title={`${s.employee_name ?? 'Open shift'} · ${formatTime(s.starts_at)}–${formatTime(s.ends_at)}`}
                  >
                    <span className="cal__event__time">{shortTime(s.starts_at)}</span>
                    <span className="cal__event__name">{s.employee_name ?? 'Open'}</span>
                  </button>
                ))}

                {events.length > visible.length + day.pay.length + Math.min(day.timeOff.length, 2) && (
                  <span className="cal__more">
                    +{events.length - visible.length - day.pay.length - Math.min(day.timeOff.length, 2)} more
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── week view ──────────────────────────────────────────────────────────────

function WeekView({ cursor, shifts, canEdit, onSelect, onCreate }) {
  const start = startOfWeek(cursor, 0);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return d;
  });

  const HOUR_START = 5;
  const HOUR_END = 24;
  const SLOT_H = 52;
  const todayKey = toDateKey(new Date());

  return (
    <div style={{ overflowX: 'auto' }}>
      <div className="cal-week" style={{ minWidth: 780 }}>
        <div className="cal-week__gutter">
          <div className="cal-week__head" style={{ borderRight: 'none' }} />
          {Array.from({ length: HOUR_END - HOUR_START }, (_, i) => (
            <div className="cal-week__hour" key={i}>{formatHour(HOUR_START + i)}</div>
          ))}
        </div>

        {days.map((d) => {
          const key = toDateKey(d);
          const dayShifts = shifts.filter((s) => toDateKey(new Date(s.starts_at)) === key);

          return (
            <div key={key} style={{ display: 'contents' }}>
              <div className="cal-week__head" data-today={key === todayKey}>
                <div className="cal-week__dow">{DOW[d.getDay()]}</div>
                <div className="cal-week__date">{d.getDate()}</div>
              </div>

              <div className="cal-week__col" style={{ gridColumn: 'auto' }}>
                {Array.from({ length: HOUR_END - HOUR_START }, (_, i) => (
                  <div
                    className="cal-week__slot"
                    key={i}
                    onClick={canEdit ? () => onCreate(`${key}T${String(HOUR_START + i).padStart(2, '0')}:00`) : undefined}
                  />
                ))}

                {dayShifts.map((s) => {
                  const startDate = new Date(s.starts_at);
                  const endDate = new Date(s.ends_at);
                  const startH = startDate.getHours() + startDate.getMinutes() / 60;
                  const endH = endDate.getHours() + endDate.getMinutes() / 60;
                  const top = (Math.max(HOUR_START, startH) - HOUR_START) * SLOT_H;
                  const height = Math.max(24, (Math.min(HOUR_END, endH) - Math.max(HOUR_START, startH)) * SLOT_H - 3);

                  return (
                    <button
                      key={s.id}
                      className="cal-week__event"
                      style={{ top, height, '--event-color': s.color ?? '#6366f1' }}
                      onClick={() => onSelect(s)}
                    >
                      <strong className="truncate">{s.employee_name ?? 'Open shift'}</strong>
                      <span style={{ opacity: 0.85 }}>{shortTime(s.starts_at)}–{shortTime(s.ends_at)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── shift modal ────────────────────────────────────────────────────────────

function ShiftModal({ shift, employees, canEdit, onClose, onSaved }) {
  const toast = useToast();
  const isNew = shift && !shift.id;
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [repeat, setRepeat] = useState(null);

  // Reset the form whenever a different shift is opened.
  const shiftKey = shift?.id ?? shift?.startsAt ?? null;
  useEffect(() => {
    if (!shift) { setForm(null); return; }
    if (shift.id) {
      setForm({
        employeeId: shift.employee_id ?? '',
        title: shift.title ?? '',
        startsAt: toLocalInput(shift.starts_at),
        endsAt: toLocalInput(shift.ends_at),
        breakMinutes: shift.break_minutes ?? 0,
        location: shift.location ?? '',
        color: shift.color ?? SHIFT_COLORS[0],
        note: shift.note ?? '',
        status: shift.status ?? 'scheduled',
      });
    } else {
      const start = shift.startsAt;
      const end = new Date(new Date(start).getTime() + 8 * 3_600_000);
      setForm({
        employeeId: '', title: '', startsAt: start, endsAt: toLocalInput(end),
        breakMinutes: 30, location: '', color: SHIFT_COLORS[0], note: '', status: 'scheduled',
      });
    }
    setRepeat(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shiftKey]);

  if (!shift || !form) return null;

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const setInput = (key) => (e) => set(key)(e.target.value);

  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        employeeId: form.employeeId || null,
        title: form.title || null,
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: new Date(form.endsAt).toISOString(),
        breakMinutes: Number(form.breakMinutes) || 0,
        location: form.location || null,
        color: form.color,
        note: form.note || null,
        status: form.status,
      };

      if (isNew) {
        if (repeat) payload.repeat = repeat;
        const result = await Schedule.createShift(payload);
        toast.success(`Created ${result.shifts.length} shift${result.shifts.length === 1 ? '' : 's'}`);
      } else {
        await Schedule.updateShift(shift.id, payload);
        toast.success('Shift updated');
      }
      onSaved();
    } catch (err) {
      toast.error('Could not save the shift', err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (scope) => {
    setBusy(true);
    try {
      await Schedule.removeShift(shift.id, scope);
      toast.success('Shift deleted');
      setConfirmDelete(false);
      onSaved();
    } catch (err) {
      toast.error('Could not delete', err.message);
    } finally {
      setBusy(false);
    }
  };

  const duration = (() => {
    const ms = new Date(form.endsAt) - new Date(form.startsAt);
    if (!Number.isFinite(ms) || ms <= 0) return 0;
    return Math.max(0, ms / 3_600_000 - (Number(form.breakMinutes) || 0) / 60);
  })();

  const employee = employees.find((e) => e.id === form.employeeId);
  const cost = employee?.pay_type === 'hourly' ? Math.round(duration * employee.pay_rate_cents) : 0;

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={isNew ? 'New shift' : 'Edit shift'}
        subtitle={duration > 0 ? `${duration.toFixed(2)} paid hours${cost ? ` · about ${money(cost)}` : ''}` : undefined}
        footer={
          canEdit && (
            <>
              {!isNew && (
                <Button variant="ghost" icon={IconTrash} onClick={() => setConfirmDelete(true)} style={{ marginRight: 'auto' }}>
                  Delete
                </Button>
              )}
              <Button variant="ghost" onClick={onClose}>Cancel</Button>
              <Button variant="primary" onClick={save} loading={busy}>{isNew ? 'Create shift' : 'Save changes'}</Button>
            </>
          )
        }
      >
        <div className="col gap-16">
          <Field label="Assigned to" hint="Leave empty to post it as an open shift.">
            <Select value={form.employeeId} onChange={setInput('employeeId')} disabled={!canEdit}>
              <option value="">Open shift — unassigned</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.display_name}{e.department ? ` · ${e.department}` : ''}</option>
              ))}
            </Select>
          </Field>

          <Field label="Title">
            <Input value={form.title} onChange={setInput('title')} placeholder="Opening — Warehouse" disabled={!canEdit} />
          </Field>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <Field label="Starts" required>
              <Input type="datetime-local" value={form.startsAt} onChange={setInput('startsAt')} disabled={!canEdit} />
            </Field>
            <Field label="Ends" required>
              <Input type="datetime-local" value={form.endsAt} onChange={setInput('endsAt')} disabled={!canEdit} />
            </Field>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
            <Field label="Break (min)">
              <Input type="number" min="0" max="480" value={form.breakMinutes} onChange={setInput('breakMinutes')} disabled={!canEdit} />
            </Field>
            <Field label="Location">
              <Input value={form.location} onChange={setInput('location')} disabled={!canEdit} />
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={setInput('status')} disabled={!canEdit}>
                <option value="draft">Draft</option>
                <option value="scheduled">Scheduled</option>
                <option value="published">Published</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </Field>
          </div>

          <Field label="Color">
            <div className="row gap-8">
              {SHIFT_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => set('color')(c)}
                  disabled={!canEdit}
                  aria-label={`Color ${c}`}
                  style={{
                    width: 26, height: 26, borderRadius: 8, background: c,
                    border: form.color === c ? '2px solid var(--ink)' : '2px solid transparent',
                    boxShadow: form.color === c ? '0 0 0 2px rgba(255,255,255,0.2)' : 'none',
                  }}
                />
              ))}
            </div>
          </Field>

          <Field label="Note">
            <Textarea value={form.note} onChange={setInput('note')} disabled={!canEdit} />
          </Field>

          {isNew && canEdit && (
            <fieldset className="fieldset">
              <legend className="fieldset__legend">Repeat</legend>
              <Checkbox
                checked={Boolean(repeat)}
                onChange={(on) => setRepeat(on ? { frequency: 'weekly', interval: 1, count: 4, weekdays: [] } : null)}
                label="Create a recurring series"
              />

              {repeat && (
                <div className="col gap-14" style={{ marginTop: 14 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
                    <Field label="Frequency">
                      <Select value={repeat.frequency} onChange={(e) => setRepeat((r) => ({ ...r, frequency: e.target.value }))}>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                      </Select>
                    </Field>
                    <Field label="Every">
                      <Input
                        type="number" min="1" max="12" value={repeat.interval}
                        onChange={(e) => setRepeat((r) => ({ ...r, interval: Number(e.target.value) || 1 }))}
                      />
                    </Field>
                    <Field label="Occurrences">
                      <Input
                        type="number" min="1" max="60" value={repeat.count}
                        onChange={(e) => setRepeat((r) => ({ ...r, count: Number(e.target.value) || 1 }))}
                      />
                    </Field>
                  </div>

                  {repeat.frequency === 'weekly' && (
                    <Field label="On these days" hint="Leave empty to repeat on the same weekday as the start date.">
                      <div className="row gap-6 wrap">
                        {DOW.map((d, i) => (
                          <button
                            key={d}
                            className="chip"
                            data-active={repeat.weekdays?.includes(i)}
                            onClick={() => setRepeat((r) => {
                              const days = new Set(r.weekdays ?? []);
                              days.has(i) ? days.delete(i) : days.add(i);
                              return { ...r, weekdays: [...days] };
                            })}
                          >
                            {d}
                          </button>
                        ))}
                      </div>
                    </Field>
                  )}
                </div>
              )}
            </fieldset>
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => remove(shift.series_id ? 'series' : undefined)}
        loading={busy}
        title="Delete this shift?"
        message={shift.series_id
          ? 'This shift is part of a recurring series. Deleting removes every occurrence in the series.'
          : 'This removes the shift from the calendar. Any time entries already created from it are kept.'}
        confirmLabel="Delete"
      />
    </>
  );
}

// ── time off ───────────────────────────────────────────────────────────────

function TimeOffModal({ open, onClose, onChanged, employees, canEdit }) {
  const toast = useToast();
  const [tab, setTab] = useState('pending');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    employeeId: '', kind: 'pto', startDate: toDateKey(new Date()),
    endDate: toDateKey(new Date()), hoursPerDay: 8, reason: '',
  });
  const [busy, setBusy] = useState(false);

  const { data, reload } = useAsync(() => Schedule.timeOff({ status: tab === 'all' ? 'all' : tab }), [tab, open]);
  const requests = data?.requests ?? [];

  const decide = async (id, decision) => {
    try {
      const result = await Schedule.decideTimeOff(id, decision);
      toast.success(
        `Request ${decision}`,
        result.entriesCreated ? `${result.entriesCreated} paid-leave entries added to timesheets.` : undefined
      );
      reload();
      onChanged();
    } catch (err) {
      toast.error('Could not update the request', err.message);
    }
  };

  const create = async () => {
    setBusy(true);
    try {
      await Schedule.requestTimeOff({ ...form, hoursPerDay: Number(form.hoursPerDay) });
      toast.success('Time-off request created');
      setCreating(false);
      setForm((f) => ({ ...f, reason: '' }));
      reload();
      onChanged();
    } catch (err) {
      toast.error('Could not create the request', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Time off"
      subtitle="Approving a paid request writes the leave hours straight into timesheets."
      size="wide"
      footer={canEdit && <Button variant="primary" icon={IconPlus} onClick={() => setCreating(true)}>New request</Button>}
    >
      <div className="col gap-16">
        <Tabs
          tabs={[
            { value: 'pending', label: 'Pending' },
            { value: 'approved', label: 'Approved' },
            { value: 'all', label: 'All' },
          ]}
          value={tab}
          onChange={setTab}
        />

        {requests.length === 0 ? (
          <Empty icon={IconCalendar} title="Nothing here" text={`No ${tab} time-off requests.`} />
        ) : (
          <div className="col">
            {requests.map((r) => {
              const name = `${r.preferred_name || r.first_name} ${r.last_name}`;
              return (
                <div className="list-row" key={r.id}>
                  <Avatar name={name} seed={r.avatar_seed} size="sm" />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row gap-8">
                      <span className="small" style={{ fontWeight: 570 }}>{name}</span>
                      <Badge variant={r.kind === 'sick' ? 'warn' : 'brand'}>{titleCase(r.kind)}</Badge>
                    </div>
                    <div className="tiny dim">
                      {formatDate(r.start_date)} – {formatDate(r.end_date)} · {r.hours_per_day}h/day
                      {r.reason && ` · ${r.reason}`}
                    </div>
                  </div>

                  {r.status === 'pending' && canEdit ? (
                    <div className="row gap-6">
                      <Button size="sm" variant="ok" icon={IconCheck} onClick={() => decide(r.id, 'approved')}>Approve</Button>
                      <Button size="sm" variant="ghost" icon={IconX} onClick={() => decide(r.id, 'denied')} aria-label="Deny" />
                    </div>
                  ) : (
                    <Badge variant={r.status === 'approved' ? 'ok' : r.status === 'denied' ? 'bad' : 'neutral'}>
                      {titleCase(r.status)}
                    </Badge>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {creating && (
          <fieldset className="fieldset">
            <legend className="fieldset__legend">New request</legend>
            <div className="col gap-14">
              <Field label="Employee" required>
                <Select value={form.employeeId} onChange={(e) => setForm((f) => ({ ...f, employeeId: e.target.value }))}>
                  <option value="">Choose…</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.display_name}</option>)}
                </Select>
              </Field>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                <Field label="Type">
                  <Select value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}>
                    <option value="pto">PTO</option>
                    <option value="sick">Sick</option>
                    <option value="unpaid">Unpaid</option>
                    <option value="bereavement">Bereavement</option>
                  </Select>
                </Field>
                <Field label="From">
                  <Input type="date" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} />
                </Field>
                <Field label="To">
                  <Input type="date" value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} />
                </Field>
                <Field label="Hours/day">
                  <Input type="number" min="0" max="24" step="0.5" value={form.hoursPerDay}
                    onChange={(e) => setForm((f) => ({ ...f, hoursPerDay: e.target.value }))} />
                </Field>
              </div>

              <Field label="Reason">
                <Input value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} />
              </Field>

              <div className="row gap-8">
                <Button variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>
                <Button variant="primary" onClick={create} loading={busy} disabled={!form.employeeId}>Create request</Button>
              </div>
            </div>
          </fieldset>
        )}
      </div>
    </Modal>
  );
}

// ── helpers ────────────────────────────────────────────────────────────────

function computeRange(cursor, view) {
  if (view === 'week') {
    const from = startOfWeek(cursor, 0);
    const to = new Date(from);
    to.setDate(to.getDate() + 7);
    return {
      from, to,
      label: `${formatDate(from, { month: 'long', day: 'numeric' })} – ${formatDate(new Date(to.getTime() - 1), { month: 'short', day: 'numeric', year: 'numeric' })}`,
    };
  }

  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const from = startOfWeek(first, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 42);
  return {
    from, to,
    label: cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
  };
}

function defaultStart() {
  const d = new Date();
  d.setHours(9, 0, 0, 0);
  return toLocalInput(d);
}

function shortTime(iso) {
  const d = new Date(iso);
  const h = d.getHours();
  const m = d.getMinutes();
  const suffix = h >= 12 ? 'p' : 'a';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12}${suffix}` : `${h12}:${String(m).padStart(2, '0')}${suffix}`;
}

function formatHour(h) {
  if (h === 0 || h === 24) return '12a';
  if (h === 12) return '12p';
  return h > 12 ? `${h - 12}p` : `${h}a`;
}
