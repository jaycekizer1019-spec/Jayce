import { useId, useMemo, useState } from 'react';
import { money, moneyCompact } from '../lib/format.js';

/**
 * Hand-rolled SVG charts — no charting dependency, fully theme-aware, and
 * they inherit the app's accent ramp so everything reads as one system.
 */

const SERIES = ['#22d3ee', '#818cf8', '#a855f7', '#34d399', '#fbbf24', '#fb7185', '#38bdf8', '#f472b6'];
export const seriesColor = (i) => SERIES[i % SERIES.length];

const niceMax = (value) => {
  if (value <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(value));
  return Math.ceil(value / mag) * mag;
};

// ── sparkline ──────────────────────────────────────────────────────────────

export function Sparkline({ data = [], color = '#22d3ee', height = 32, fill = true }) {
  const gid = useId();
  if (data.length < 2) return <div style={{ height }} />;

  const max = Math.max(...data);
  const min = Math.min(...data);
  const span = max - min || 1;
  const w = 100;

  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = height - 3 - ((v - min) / span) * (height - 6);
    return [x, y];
  });

  const line = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const area = `${line} L${w},${height} L0,${height} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" style={{ width: '100%', height }}>
      <defs>
        <linearGradient id={`sp-${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {fill && <path d={area} fill={`url(#sp-${gid})`} />}
      <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
        vectorEffect="non-scaling-stroke" />
      <circle cx={points.at(-1)[0]} cy={points.at(-1)[1]} r="2.2" fill={color} />
    </svg>
  );
}

// ── grouped bar chart ──────────────────────────────────────────────────────

/**
 * @param {Array<{label:string, values:number[]}>} data
 * @param {string[]} series  legend labels, one per value index
 */
export function BarChart({ data = [], series = [], height = 260, formatter = moneyCompact }) {
  const gid = useId();
  const [hover, setHover] = useState(null);

  const { max, padL, padB, padT, w, plotH, plotW } = useMemo(() => {
    const flat = data.flatMap((d) => d.values);
    return {
      max: niceMax(Math.max(...flat, 1)),
      padL: 62, padB: 34, padT: 12,
      w: 720,
      plotH: height - 34 - 12,
      plotW: 720 - 62 - 10,
    };
  }, [data, height]);

  if (!data.length) {
    return <div className="center dim small" style={{ height }}>No data yet.</div>;
  }

  const groupW = plotW / data.length;
  const barCount = series.length || 1;
  const barW = Math.min(26, (groupW * 0.66) / barCount);
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="pos-rel">
      <svg viewBox={`0 0 ${w} ${height}`} style={{ width: '100%', height }} role="img">
        <defs>
          {series.map((_, i) => (
            <linearGradient key={i} id={`bar-${gid}-${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={seriesColor(i)} stopOpacity="1" />
              <stop offset="100%" stopColor={seriesColor(i)} stopOpacity="0.45" />
            </linearGradient>
          ))}
        </defs>

        {ticks.map((t) => {
          const y = padT + plotH - t * plotH;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - 10} y2={y} stroke="var(--line)" strokeWidth="1" />
              <text x={padL - 9} y={y + 4} textAnchor="end" fontSize="10" fill="var(--ink-3)" fontFamily="var(--mono)">
                {formatter(max * t)}
              </text>
            </g>
          );
        })}

        {data.map((group, gi) => {
          const gx = padL + gi * groupW;
          const clusterW = barW * barCount + 3 * (barCount - 1);
          const startX = gx + (groupW - clusterW) / 2;

          return (
            <g key={gi}
              onMouseEnter={() => setHover(gi)}
              onMouseLeave={() => setHover(null)}
            >
              <rect x={gx} y={padT} width={groupW} height={plotH} fill={hover === gi ? 'rgba(255,255,255,0.04)' : 'transparent'} />
              {group.values.map((v, si) => {
                const h = max > 0 ? Math.max(1, (v / max) * plotH) : 1;
                return (
                  <rect
                    key={si}
                    x={startX + si * (barW + 3)}
                    y={padT + plotH - h}
                    width={barW}
                    height={h}
                    rx="3"
                    fill={`url(#bar-${gid}-${si})`}
                    opacity={hover === null || hover === gi ? 1 : 0.35}
                    style={{ transition: 'opacity 0.16s' }}
                  />
                );
              })}
              <text x={gx + groupW / 2} y={height - 12} textAnchor="middle" fontSize="10" fill="var(--ink-3)">
                {group.label}
              </text>
            </g>
          );
        })}
      </svg>

      {hover !== null && (
        <div className="panel" style={{
          position: 'absolute', top: 4, right: 4, pointerEvents: 'none',
          background: 'var(--bg-raise)', padding: '9px 12px', minWidth: 150,
        }}>
          <div className="tiny" style={{ fontWeight: 660, marginBottom: 5 }}>{data[hover].label}</div>
          {series.map((s, i) => (
            <div key={s} className="row-between tiny" style={{ gap: 14 }}>
              <span className="row gap-6">
                <span style={{ width: 8, height: 8, borderRadius: 2, background: seriesColor(i) }} />
                <span className="dim">{s}</span>
              </span>
              <span className="mono">{money(data[hover].values[i])}</span>
            </div>
          ))}
        </div>
      )}

      {series.length > 1 && (
        <div className="row gap-16 wrap" style={{ marginTop: 8, justifyContent: 'center' }}>
          {series.map((s, i) => (
            <span key={s} className="row gap-6 tiny dim">
              <span style={{ width: 9, height: 9, borderRadius: 3, background: seriesColor(i) }} />
              {s}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ── area / line chart ──────────────────────────────────────────────────────

export function AreaChart({ data = [], height = 240, color = '#22d3ee', label = 'Value', formatter = moneyCompact }) {
  const gid = useId();
  const [hover, setHover] = useState(null);

  if (data.length < 2) {
    return <div className="center dim small" style={{ height }}>Not enough history yet.</div>;
  }

  const w = 720;
  const padL = 62; const padB = 30; const padT = 12;
  const plotW = w - padL - 12;
  const plotH = height - padB - padT;
  const max = niceMax(Math.max(...data.map((d) => d.value), 1));

  const pts = data.map((d, i) => [
    padL + (i / (data.length - 1)) * plotW,
    padT + plotH - (d.value / max) * plotH,
  ]);

  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${pts.at(-1)[0]},${padT + plotH} L${pts[0][0]},${padT + plotH} Z`;

  return (
    <div className="pos-rel">
      <svg viewBox={`0 0 ${w} ${height}`} style={{ width: '100%', height }}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={`ar-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.42" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + plotH - t * plotH;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - 12} y2={y} stroke="var(--line)" />
              <text x={padL - 9} y={y + 4} textAnchor="end" fontSize="10" fill="var(--ink-3)" fontFamily="var(--mono)">
                {formatter(max * t)}
              </text>
            </g>
          );
        })}

        <path d={area} fill={`url(#ar-${gid})`} />
        <path d={line} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />

        {pts.map(([x, y], i) => (
          <g key={i}>
            <rect
              x={x - plotW / (data.length - 1) / 2} y={padT}
              width={plotW / (data.length - 1)} height={plotH}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            />
            <circle cx={x} cy={y} r={hover === i ? 5 : 3} fill={hover === i ? '#fff' : color}
              stroke={color} strokeWidth="2" style={{ transition: 'r 0.14s' }} />
          </g>
        ))}

        {hover !== null && (
          <line x1={pts[hover][0]} y1={padT} x2={pts[hover][0]} y2={padT + plotH}
            stroke={color} strokeWidth="1" strokeDasharray="3 3" opacity="0.6" />
        )}

        {data.map((d, i) => (
          i % Math.ceil(data.length / 8) === 0 || i === data.length - 1 ? (
            <text key={i} x={pts[i][0]} y={height - 10} textAnchor="middle" fontSize="10" fill="var(--ink-3)">
              {d.label}
            </text>
          ) : null
        ))}
      </svg>

      {hover !== null && (
        <div className="panel" style={{
          position: 'absolute', top: 4, right: 4, pointerEvents: 'none', background: 'var(--bg-raise)',
        }}>
          <div className="tiny dim">{data[hover].label}</div>
          <div className="mono" style={{ fontWeight: 660, color }}>{money(data[hover].value)}</div>
          <div className="tiny dim">{label}</div>
        </div>
      )}
    </div>
  );
}

// ── donut ──────────────────────────────────────────────────────────────────

export function Donut({ data = [], size = 190, thickness = 22, centerLabel, centerValue }) {
  const [hover, setHover] = useState(null);
  const total = data.reduce((s, d) => s + d.value, 0);

  if (total <= 0) {
    return <div className="center dim small" style={{ height: size }}>No data yet.</div>;
  }

  const r = (size - thickness) / 2;
  const c = size / 2;
  const circumference = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="row gap-20 wrap" style={{ justifyContent: 'center' }}>
      <div className="pos-rel" style={{ width: size, height: size, flexShrink: 0 }}>
        <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
          {data.map((d, i) => {
            const frac = d.value / total;
            const dash = frac * circumference;
            const el = (
              <circle
                key={i}
                cx={c} cy={c} r={r}
                fill="none"
                stroke={d.color ?? seriesColor(i)}
                strokeWidth={hover === i ? thickness + 4 : thickness}
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
                opacity={hover === null || hover === i ? 1 : 0.4}
                style={{ transition: 'all 0.18s var(--ease)', cursor: 'pointer' }}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            );
            offset += dash;
            return el;
          })}
        </svg>
        <div style={{
          position: 'absolute', inset: 0, display: 'grid', placeItems: 'center',
          textAlign: 'center', pointerEvents: 'none',
        }}>
          <div>
            <div style={{ fontSize: '1.28rem', fontWeight: 700, letterSpacing: '-0.03em' }}>
              {hover !== null ? money(data[hover].value) : centerValue}
            </div>
            <div className="tiny dim">{hover !== null ? data[hover].label : centerLabel}</div>
          </div>
        </div>
      </div>

      <div className="col gap-8" style={{ minWidth: 168 }}>
        {data.map((d, i) => (
          <button
            key={i}
            className="row-between"
            style={{ gap: 14, opacity: hover === null || hover === i ? 1 : 0.5, transition: 'opacity 0.16s', textAlign: 'left' }}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span className="row gap-8 small">
              <span style={{ width: 10, height: 10, borderRadius: 3, background: d.color ?? seriesColor(i), flexShrink: 0 }} />
              <span className="truncate">{d.label}</span>
            </span>
            <span className="mono tiny dim">{((d.value / total) * 100).toFixed(0)}%</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ── horizontal ranked bars ─────────────────────────────────────────────────

export function RankedBars({ data = [], formatter = money }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  if (!data.length) return <div className="center dim small" style={{ height: 120 }}>No data yet.</div>;

  return (
    <div className="col gap-12">
      {data.map((d, i) => (
        <div key={d.label}>
          <div className="row-between" style={{ marginBottom: 5 }}>
            <span className="small truncate">{d.label}</span>
            <span className="mono tiny">{formatter(d.value)}</span>
          </div>
          <div className="meter">
            <div
              className="meter__fill"
              style={{
                width: `${(d.value / max) * 100}%`,
                background: `linear-gradient(90deg, ${seriesColor(i)}, ${seriesColor(i)}88)`,
              }}
            />
          </div>
          {d.sub && <div className="tiny dim" style={{ marginTop: 3 }}>{d.sub}</div>}
        </div>
      ))}
    </div>
  );
}
