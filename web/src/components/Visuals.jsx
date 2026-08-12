import { useId } from 'react';

/**
 * Generated SVG artwork. Everything is drawn inline so the app has real visual
 * presence with no image assets, no external requests, and crisp rendering at
 * any size.
 */

// ── ambient page background ────────────────────────────────────────────────

export const Ambient = () => (
  <div className="ambient" aria-hidden="true">
    <div className="ambient__grid" />
    <div className="ambient__mesh ambient__mesh--a" />
    <div className="ambient__mesh ambient__mesh--b" />
    <div className="ambient__mesh ambient__mesh--c" />
    <div className="ambient__noise" />
  </div>
);

// ── brand mark ─────────────────────────────────────────────────────────────

export function BrandMark({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3.4 21 21h-4.9l-1.6-3.6H9.5L7.9 21H3l9-17.6Zm0 6.5-2 4.6h4l-2-4.6Z" fill="#05070f" />
    </svg>
  );
}

/**
 * Hero artwork: an animated node graph over concentric rings, suggesting
 * money routing from a funding source out to employees.
 */
export function HeroArt() {
  const gid = useId();

  // Employee endpoints arranged on an arc around the hub.
  const nodes = [
    { x: 292, y: 62, r: 5.5, d: 0 },
    { x: 336, y: 118, r: 4.5, d: 0.6 },
    { x: 348, y: 196, r: 6, d: 1.2 },
    { x: 316, y: 268, r: 4.5, d: 1.8 },
    { x: 258, y: 312, r: 5, d: 2.4 },
    { x: 186, y: 296, r: 4, d: 3 },
    { x: 142, y: 232, r: 5, d: 3.6 },
    { x: 160, y: 142, r: 4.5, d: 4.2 },
  ];
  const hub = { x: 232, y: 190 };

  return (
    <svg className="hero__art" viewBox="0 0 460 380" fill="none" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`hg-${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="55%" stopColor="#6366f1" />
          <stop offset="100%" stopColor="#a855f7" />
        </linearGradient>
        <radialGradient id={`hub-${gid}`}>
          <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#6366f1" stopOpacity="0.1" />
        </radialGradient>
        <filter id={`glow-${gid}`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="5" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>

      {/* concentric orbit rings */}
      {[70, 108, 146, 184].map((r, i) => (
        <circle
          key={r} cx={hub.x} cy={hub.y} r={r}
          stroke={`url(#hg-${gid})`} strokeOpacity={0.16 - i * 0.028}
          strokeWidth="1" fill="none"
          strokeDasharray={i % 2 ? '4 8' : undefined}
        />
      ))}

      {/* routing paths, animated to suggest funds in motion */}
      {nodes.map((n, i) => (
        <path
          key={`p${i}`}
          d={`M${hub.x},${hub.y} Q${(hub.x + n.x) / 2 + (i % 2 ? 26 : -26)},${(hub.y + n.y) / 2} ${n.x},${n.y}`}
          stroke={`url(#hg-${gid})`}
          strokeWidth="1.3"
          strokeOpacity="0.5"
          fill="none"
          strokeDasharray="5 9"
          style={{ animation: `dash-flow ${7 + i * 0.7}s linear infinite` }}
        />
      ))}

      {/* endpoint nodes */}
      {nodes.map((n, i) => (
        <g key={`n${i}`}>
          <circle cx={n.x} cy={n.y} r={n.r + 5} fill={`url(#hg-${gid})`} opacity="0.13" />
          <circle
            cx={n.x} cy={n.y} r={n.r}
            fill={`url(#hg-${gid})`}
            style={{ animation: `count-glow ${3 + i * 0.3}s ease-in-out ${n.d}s infinite` }}
          />
        </g>
      ))}

      {/* hub */}
      <circle cx={hub.x} cy={hub.y} r="46" fill={`url(#hub-${gid})`} opacity="0.55" />
      <circle cx={hub.x} cy={hub.y} r="25" fill="#0a0f20" stroke={`url(#hg-${gid})`} strokeWidth="1.6" filter={`url(#glow-${gid})`} />
      <path
        d={`M${hub.x - 9},${hub.y + 7} L${hub.x},${hub.y - 11} L${hub.x + 9},${hub.y + 7} M${hub.x - 4.6},${hub.y + 1.4} L${hub.x + 4.6},${hub.y + 1.4}`}
        stroke={`url(#hg-${gid})`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none"
      />
    </svg>
  );
}

/** Decorative circuit lattice for the auth showcase panel. */
export function CircuitField() {
  const gid = useId();
  const lines = [
    'M20 60 H120 V140 H240', 'M20 180 H90 V260 H210 V320',
    'M300 20 V90 H200 V170', 'M340 120 V220 H260 V300',
    'M60 340 H160 V240', 'M380 60 H300 V130 H360 V240',
  ];
  const dots = [[120, 140], [240, 140], [90, 260], [210, 320], [200, 90], [200, 170], [260, 300], [160, 240], [300, 130], [360, 240]];

  return (
    <svg
      viewBox="0 0 400 380"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.4, pointerEvents: 'none' }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`cf-${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#a855f7" stopOpacity="0.25" />
        </linearGradient>
      </defs>
      {lines.map((d, i) => (
        <path key={i} d={d} stroke={`url(#cf-${gid})`} strokeWidth="1.2" fill="none"
          strokeDasharray="4 7" style={{ animation: `dash-flow ${9 + i}s linear infinite` }} />
      ))}
      {dots.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="2.6" fill="#67e8f9"
          style={{ animation: `count-glow ${2.5 + (i % 4) * 0.6}s ease-in-out infinite` }} />
      ))}
    </svg>
  );
}

/**
 * A stylized paycheck illustration for empty states and the auth showcase.
 */
export function CheckArt({ width = 300 }) {
  const gid = useId();
  return (
    <svg width={width} viewBox="0 0 300 168" fill="none" aria-hidden="true" style={{ maxWidth: '100%' }}>
      <defs>
        <linearGradient id={`ck-${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="100%" stopColor="#6366f1" />
        </linearGradient>
        <linearGradient id={`ckbg-${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#131a33" />
          <stop offset="100%" stopColor="#0b1020" />
        </linearGradient>
      </defs>

      <rect x="6" y="14" width="288" height="146" rx="13" fill="#080d1c" opacity="0.6" />
      <rect x="2" y="6" width="288" height="146" rx="13" fill={`url(#ckbg-${gid})`} />
      <rect x="2" y="6" width="288" height="146" rx="13" fill="none" stroke={`url(#ck-${gid})`} strokeOpacity="0.4" />

      {/* header band */}
      <path d="M2 19a13 13 0 0 1 13-13h262a13 13 0 0 1 13 13v17H2V19Z" fill={`url(#ck-${gid})`} fillOpacity="0.14" />
      <circle cx="24" cy="21" r="8" fill={`url(#ck-${gid})`} />
      <rect x="40" y="16" width="72" height="5" rx="2.5" fill="#67e8f9" fillOpacity="0.65" />
      <rect x="40" y="25" width="46" height="4" rx="2" fill="#8e9bc0" fillOpacity="0.5" />

      {/* payee + amount */}
      <rect x="20" y="54" width="104" height="5" rx="2.5" fill="#64719a" />
      <rect x="20" y="66" width="140" height="8" rx="4" fill="#c9d3ee" fillOpacity="0.8" />

      <rect x="186" y="52" width="88" height="34" rx="8" fill={`url(#ck-${gid})`} fillOpacity="0.16" stroke={`url(#ck-${gid})`} strokeOpacity="0.4" />
      <rect x="196" y="62" width="68" height="13" rx="4" fill={`url(#ck-${gid})`} fillOpacity="0.85" />

      {/* line items */}
      {[100, 112, 124].map((y, i) => (
        <g key={y}>
          <rect x="20" y={y} width={92 - i * 14} height="4" rx="2" fill="#414d75" />
          <rect x={214 + i * 8} y={y} width={60 - i * 8} height="4" rx="2" fill="#414d75" />
        </g>
      ))}

      {/* MICR line */}
      <g fontFamily="monospace" fontSize="9" fill="#64719a">
        <text x="20" y="145">⑈021000021⑈ ••••4471⑈ 1042</text>
      </g>
    </svg>
  );
}

/** Small inline bank/institution glyph. */
export function BankGlyph({ size = 34, color = '#6366f1' }) {
  return (
    <div
      style={{
        width: size, height: size, borderRadius: 9, flexShrink: 0,
        display: 'grid', placeItems: 'center',
        background: `linear-gradient(135deg, ${color}33, ${color}14)`,
        border: `1px solid ${color}44`,
        color,
      }}
    >
      <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 10h18M5.5 10v8M10 10v8M14 10v8M18.5 10v8M2.5 21h19M12 3l9 5H3l9-5Z" />
      </svg>
    </div>
  );
}

/** Radial progress ring used for funding/coverage readouts. */
export function ProgressRing({ value = 0, max = 100, size = 108, thickness = 9, label, sublabel, color = '#22d3ee' }) {
  const pct = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const r = (size - thickness) / 2;
  const circumference = 2 * Math.PI * r;

  return (
    <div className="pos-rel" style={{ width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={thickness} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={color} strokeWidth={thickness} strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - pct)}
          style={{ transition: 'stroke-dashoffset 0.7s var(--ease)' }}
        />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
        <div>
          <div style={{ fontSize: '1.06rem', fontWeight: 700, letterSpacing: '-0.02em' }}>{label}</div>
          {sublabel && <div className="tiny dim">{sublabel}</div>}
        </div>
      </div>
    </div>
  );
}
