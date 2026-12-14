import type { ShipShape, SkinPalette } from './characters';

const TAU = Math.PI * 2;

type Pts = [number, number][];

function path(ctx: CanvasRenderingContext2D, pts: Pts, r: number): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * r, y * r) : ctx.lineTo(x * r, y * r)));
  ctx.closePath();
}

/** Mirror a list of points across the x axis, producing a closed symmetric outline. */
function mirror(half: Pts): Pts {
  const back = half.slice(1, -1).reverse().map(([x, y]) => [x, -y] as [number, number]);
  return [...half, ...back];
}

const HULLS: Record<Exclude<ShipShape, 'ring'>, Pts> = {
  arrow: mirror([[1.55, 0], [0.55, 0.32], [-0.95, 1.08], [-0.62, 0.36], [-0.42, 0]]),
  dart: mirror([[1.9, 0], [0.7, 0.22], [0.05, 0.36], [-0.95, 0.95], [-0.75, 0.3], [-0.55, 0]]),
  stealth: mirror([[1.3, 0], [0.35, 0.42], [-0.65, 1.38], [-0.85, 1.12], [-0.5, 0.5], [-0.72, 0.22], [-0.5, 0]]),
  heavy: mirror([[1.28, 0], [1.12, 0.38], [0.45, 0.62], [0.25, 1.08], [-0.95, 1.08], [-0.98, 0.42], [-0.72, 0]]),
  trident: mirror([[1.7, 0], [0.75, 0.18], [0.7, 0.42], [1.25, 0.72], [0.4, 0.82], [-0.95, 1.0], [-0.6, 0.3], [-0.5, 0]]),
};

/** Inner panel lines (drawn in the accent colour) for extra detail. */
const PANELS: Record<Exclude<ShipShape, 'ring'>, Pts[]> = {
  arrow: [[[0.9, 0], [-0.3, 0.55]], [[0.9, 0], [-0.3, -0.55]]],
  dart: [[[1.3, 0], [-0.4, 0.5]], [[1.3, 0], [-0.4, -0.5]], [[0.2, 0.62], [-0.6, 0.62]], [[0.2, -0.62], [-0.6, -0.62]]],
  stealth: [[[0.75, 0], [-0.45, 0.85]], [[0.75, 0], [-0.45, -0.85]], [[0.2, 0.2], [-0.3, 0.2]], [[0.2, -0.2], [-0.3, -0.2]]],
  heavy: [[[0.8, 0.5], [-0.7, 0.5]], [[0.8, -0.5], [-0.7, -0.5]], [[0.2, 0.85], [-0.75, 0.85]], [[0.2, -0.85], [-0.75, -0.85]]],
  trident: [[[1.2, 0.62], [0.3, 0.62]], [[1.2, -0.62], [0.3, -0.62]], [[1.2, 0], [-0.3, 0]]],
};

/** Where the engine nozzles sit (x, y) in radius units. */
const ENGINES: Record<ShipShape, [number, number][]> = {
  arrow: [[-0.5, 0]],
  dart: [[-0.62, 0]],
  stealth: [[-0.62, 0.35], [-0.62, -0.35]],
  heavy: [[-0.95, 0.65], [-0.95, -0.65]],
  trident: [[-0.6, 0.45], [-0.6, -0.45]],
  ring: [[-0.85, 0]],
};

export interface ShipDrawOptions {
  time: number;
  /** 0..1 how hard the engines are burning. */
  thrust: number;
  /** 0..1 white flash (hurt). */
  flash?: number;
  /** Draw extra glow strokes (high quality). */
  high?: boolean;
}

/**
 * Draw a ship centred on the origin and facing +x. The caller is responsible for
 * translating/rotating the context and for any soft glow sprite behind the ship.
 */
export function drawShip(ctx: CanvasRenderingContext2D, shape: ShipShape, pal: SkinPalette, r: number, o: ShipDrawOptions): void {
  const { time, thrust } = o;
  const flash = o.flash ?? 0;

  // --- engine flames (additive)
  const prevOp = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  for (const [ex, ey] of ENGINES[shape]) {
    const flick = 0.75 + Math.sin(time * 47 + ey * 9) * 0.12 + Math.sin(time * 23) * 0.08;
    const len = r * (0.55 + thrust * 1.25) * flick;
    const w = r * (ENGINES[shape].length > 1 ? 0.2 : 0.3);
    const x0 = ex * r;
    const y0 = ey * r;
    const g = ctx.createLinearGradient(x0, 0, x0 - len, 0);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.25, pal.trail);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x0 + 1, y0 - w);
    ctx.quadraticCurveTo(x0 - len * 0.45, y0 - w * 1.1, x0 - len, y0);
    ctx.quadraticCurveTo(x0 - len * 0.45, y0 + w * 1.1, x0 + 1, y0 + w);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalCompositeOperation = prevOp;

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (shape === 'ring') {
    drawRingShip(ctx, pal, r, time, flash, !!o.high);
    return;
  }

  // --- hull
  const hull = HULLS[shape];
  const grad = ctx.createLinearGradient(r * 1.5, 0, -r, 0);
  grad.addColorStop(0, mixHull(pal, 0.35));
  grad.addColorStop(1, pal.hull);
  if (o.high) {
    // soft outer stroke for a neon tube look
    path(ctx, hull, r);
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  path(ctx, hull, r);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = flash > 0.5 ? '#ffffff' : pal.primary;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // --- panel lines
  ctx.strokeStyle = pal.accent;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const [[x1, y1], [x2, y2]] of PANELS[shape]) {
    ctx.moveTo(x1 * r, y1 * r);
    ctx.lineTo(x2 * r, y2 * r);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  // --- wingtip running lights (blink)
  const blink = (Math.sin(time * 6) + 1) / 2;
  const tips = hull.filter(([, y]) => Math.abs(y) > 0.9);
  ctx.fillStyle = pal.accent;
  for (const [x, y] of tips) {
    ctx.globalAlpha = 0.45 + blink * 0.55;
    ctx.beginPath();
    ctx.arc(x * r, y * r, 1.6, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // --- cockpit
  cockpit(ctx, pal, r, shape === 'dart' ? 0.45 : shape === 'heavy' ? 0.3 : 0.2, time, flash);
}

function cockpit(ctx: CanvasRenderingContext2D, pal: SkinPalette, r: number, x: number, time: number, flash: number): void {
  const pulse = 1 + Math.sin(time * 5) * 0.08;
  ctx.fillStyle = pal.primary;
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.ellipse(x * r, 0, r * 0.42 * pulse, r * 0.26 * pulse, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = flash > 0.5 ? '#ffffff' : pal.core;
  ctx.beginPath();
  ctx.ellipse(x * r, 0, r * 0.26, r * 0.15, 0, 0, TAU);
  ctx.fill();
}

function drawRingShip(ctx: CanvasRenderingContext2D, pal: SkinPalette, r: number, time: number, flash: number, high: boolean): void {
  // rotating tractor ring
  ctx.save();
  ctx.rotate(time * 2.4);
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.22, (i / 3) * TAU, (i / 3) * TAU + 1.3);
    ctx.stroke();
  }
  ctx.restore();
  // body
  const nose: Pts = [[1.45, 0], [0.45, 0.55], [0.45, -0.55]];
  if (high) {
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.85, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  const g = ctx.createRadialGradient(r * 0.2, 0, 0, 0, 0, r);
  g.addColorStop(0, mixHull(pal, 0.4));
  g.addColorStop(1, pal.hull);
  ctx.fillStyle = g;
  ctx.strokeStyle = flash > 0.5 ? '#ffffff' : pal.primary;
  ctx.lineWidth = 2.2;
  path(ctx, nose, r);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.85, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = pal.accent;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.55, 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 1;
  cockpit(ctx, pal, r, 0, time, flash);
}

/** A slightly lit version of the hull colour, tinted towards the primary colour. */
function mixHull(pal: SkinPalette, amount: number): string {
  const a = hexRgb(pal.hull);
  const b = hexRgb(pal.primary);
  const m = (i: number) => Math.round(a[i] + (b[i] - a[i]) * amount);
  return `rgb(${m(0)},${m(1)},${m(2)})`;
}

const rgbCache = new Map<string, [number, number, number]>();
export function hexRgb(hex: string): [number, number, number] {
  let v = rgbCache.get(hex);
  if (!v) {
    const h = hex.replace('#', '');
    v = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    rgbCache.set(hex, v);
  }
  return v;
}
