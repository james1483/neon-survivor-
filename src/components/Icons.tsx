import type { EnemyKind, PowerKind } from '../game/config';
import { ENEMIES, POWERS } from '../game/config';

function points(sides: number, r: number, cx = 32, cy = 32, rot = 0): string {
  return Array.from({ length: sides }, (_, i) => {
    const a = rot + (i / sides) * Math.PI * 2;
    return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
  }).join(' ');
}

function star(n: number, outer: number, inner: number): string {
  return Array.from({ length: n * 2 }, (_, i) => {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (n * 2)) * Math.PI * 2;
    return `${(32 + Math.cos(a) * r).toFixed(1)},${(32 + Math.sin(a) * r).toFixed(1)}`;
  }).join(' ');
}

export function EnemyIcon({ kind, size = 64 }: { kind: EnemyKind; size?: number }) {
  const c = ENEMIES[kind].color;
  const common = { fill: 'rgba(10,6,28,0.85)', stroke: c, strokeWidth: 3, strokeLinejoin: 'round' as const };
  let shape;
  switch (kind) {
    case 'drone':
      shape = (
        <>
          <circle cx="32" cy="32" r="14" {...common} />
          <path d="M 30 42 L 18 52 M 30 22 L 18 12" stroke={c} strokeWidth="3" strokeLinecap="round" fill="none" />
          <rect x="33" y="28" width="12" height="8" fill={c} />
        </>
      );
      break;
    case 'swarm':
      shape = (
        <g fill={c}>
          <polygon points="30,22 16,30 20,22 16,14" />
          <polygon points="50,34 34,42 38,34 34,26" />
          <polygon points="32,48 18,56 22,48 18,40" />
        </g>
      );
      break;
    case 'weaver':
      shape = <polygon points={star(4, 20, 8)} {...common} />;
      break;
    case 'dart':
      shape = (
        <>
          <line x1="40" y1="32" x2="62" y2="32" stroke="#ff4d5e" strokeWidth="3" strokeDasharray="5 4" />
          <polygon points="46,32 14,46 22,32 14,18" {...common} />
        </>
      );
      break;
    case 'splitter':
      shape = (
        <>
          <polygon points={points(5, 22, 32, 32, -Math.PI / 2)} {...common} />
          {[0, 1, 2].map((i) => {
            const a = (i / 3) * Math.PI * 2;
            return <circle key={i} cx={32 + Math.cos(a) * 8} cy={32 + Math.sin(a) * 8} r="4" fill={c} />;
          })}
        </>
      );
      break;
    case 'pulsar':
      shape = (
        <>
          <polygon points={star(8, 24, 13)} {...common} />
          <circle cx="32" cy="32" r="4" fill={c} />
        </>
      );
      break;
    case 'spinner':
      shape = (
        <>
          {[0, 1, 2].map((i) => {
            const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
            return <circle key={i} cx={32 + Math.cos(a) * 14} cy={32 + Math.sin(a) * 14} r="9" {...common} />;
          })}
          <circle cx="32" cy="32" r="5" fill={c} />
        </>
      );
      break;
    case 'orbiter':
      shape = (
        <>
          <circle cx="32" cy="32" r="22" fill="none" stroke={c} strokeWidth="1.5" strokeDasharray="3 5" opacity="0.6" />
          <polygon points="42,32 26,40 30,32 26,24" {...common} />
          <circle cx="32" cy="10" r="3" fill={c} />
        </>
      );
      break;
    case 'tank':
      shape = (
        <>
          <polygon points={points(6, 22)} {...common} />
          <polygon points={points(6, 12)} fill="none" stroke={c} strokeWidth="2" opacity="0.6" />
        </>
      );
      break;
    case 'sniper':
      shape = (
        <>
          <rect x="20" y="20" width="24" height="24" transform="rotate(45 32 32)" {...common} />
          <circle cx="32" cy="32" r="5" fill={c} />
        </>
      );
      break;
    case 'boss':
      shape = (
        <>
          <polygon points={points(8, 26, 32, 32, Math.PI / 8)} {...common} strokeWidth={3.5} />
          <polygon points={points(3, 15, 32, 32, -Math.PI / 2)} fill="none" stroke="#ff3df2" strokeWidth="2.5" />
          <circle cx="32" cy="32" r="5" fill={c} />
        </>
      );
      break;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="entity-icon" style={{ ['--glow' as string]: c }}>
      {shape}
    </svg>
  );
}

export function PowerIcon({ kind, size = 56 }: { kind: PowerKind; size?: number }) {
  const cfg = POWERS[kind];
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="entity-icon" style={{ ['--glow' as string]: cfg.color }}>
      {cfg.weapon ? (
        <polygon points={points(6, 23, 32, 32, Math.PI / 6)} fill="rgba(8,6,24,0.9)" stroke={cfg.color} strokeWidth="3" strokeLinejoin="round" />
      ) : (
        <circle cx="32" cy="32" r="20" fill="rgba(8,6,24,0.9)" stroke={cfg.color} strokeWidth="3" />
      )}
      <path d="M 32 6 A 26 26 0 0 1 56 40" fill="none" stroke={cfg.color} strokeWidth="2" opacity="0.5" />
      <text x="32" y="33" textAnchor="middle" dominantBaseline="middle" fill={cfg.color} fontFamily="Orbitron, sans-serif" fontWeight="700" fontSize={cfg.glyph.length > 1 ? 14 : 18}>
        {cfg.glyph}
      </text>
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#00e5ff" />
          <stop offset="1" stopColor="#a35bff" />
        </linearGradient>
      </defs>
      <polygon points={points(6, 28, 32, 32, Math.PI / 6)} fill="none" stroke="url(#logo-g)" strokeWidth="4" />
      <polygon points="46,32 22,44 28,32 22,20" fill="#0b1030" stroke="#00e5ff" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="34" cy="32" r="3.5" fill="#fff" />
    </svg>
  );
}
