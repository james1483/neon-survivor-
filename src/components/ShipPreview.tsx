import { useEffect, useRef } from 'react';
import { CHARACTERS, skinPalette, type CharacterId, type SkinId } from '../game/characters';
import { drawShip } from '../game/ship';

const glowCache = new Map<string, HTMLCanvasElement>();
function glow(color: string): HTMLCanvasElement {
  let c = glowCache.get(color);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, color);
    grad.addColorStop(0.3, color + '66');
    grad.addColorStop(1, color + '00');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    glowCache.set(color, c);
  }
  return c;
}

interface Props {
  character: CharacterId;
  skin: SkinId;
  size?: number;
  /** Animate (hover bob, engine flicker). Static previews are cheaper in long lists. */
  animate?: boolean;
  dim?: boolean;
}

/** A live-rendered ship, using exactly the same drawing code as the game. */
export function ShipPreview({ character, skin, size = 120, animate = true, dim = false }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shape = CHARACTERS[character].shape;
    let raf = 0;
    let visible = true;
    const start = performance.now();

    const draw = (now: number) => {
      const t = Math.max(0, now - start) / 1000;
      const pal = skinPalette(skin, t);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const c = size / 2;
      const r = size * 0.2;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = dim ? 0.25 : 0.7;
      ctx.drawImage(glow(pal.primary), c - size * 0.45, c - size * 0.45, size * 0.9, size * 0.9);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.translate(c + (animate ? Math.sin(t * 1.3) * 2 : 0), c + (animate ? Math.sin(t * 2.1) * 3 : 0));
      ctx.rotate(-Math.PI / 2 + (animate ? Math.sin(t * 0.9) * 0.08 : 0));
      ctx.globalAlpha = dim ? 0.45 : 1;
      drawShip(ctx, shape, pal, r, { time: t, thrust: 0.55 + (animate ? Math.sin(t * 3) * 0.15 : 0), high: true });
      ctx.restore();
      ctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (visible && !document.hidden) draw(now);
    };
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(canvas);
    if (animate && !reduced) raf = requestAnimationFrame(loop);
    else draw(start + 1200);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [character, skin, size, animate, dim]);

  return <canvas ref={ref} className="ship-preview" style={{ width: size, height: size }} aria-hidden="true" />;
}
