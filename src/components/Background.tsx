import { useEffect, useRef } from 'react';

/** Animated synthwave backdrop: drifting stars, a horizon glow and a scrolling perspective grid. */
export function Background() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0;
    let h = 0;
    let raf = 0;
    let t = 0;
    let last = performance.now();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const stars = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random() * 0.62, s: Math.random() * 1.6 + 0.3, p: Math.random() * 6 }));

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const horizon = h * 0.62;

      for (const s of stars) {
        ctx.globalAlpha = 0.35 + Math.sin(t * 1.5 + s.p) * 0.3;
        ctx.fillStyle = '#cfc9ff';
        ctx.fillRect(s.x * w, s.y * h, s.s, s.s);
      }
      ctx.globalAlpha = 1;

      const glow = ctx.createRadialGradient(w / 2, horizon, 0, w / 2, horizon, Math.max(w, h) * 0.6);
      glow.addColorStop(0, 'rgba(255,61,242,0.22)');
      glow.addColorStop(0.35, 'rgba(124,92,255,0.10)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // perspective grid
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizon, w, h - horizon);
      ctx.clip();
      ctx.lineWidth = 1;
      const lines = 16;
      for (let i = 0; i < lines; i++) {
        const z = ((i + (t * 0.6) % 1) / lines);
        const y = horizon + Math.pow(z, 2.2) * (h - horizon) * 1.05;
        ctx.strokeStyle = `rgba(0,229,255,${0.05 + z * 0.35})`;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      const cols = 24;
      for (let i = -cols; i <= cols; i++) {
        const xTop = w / 2 + i * (w / cols) * 0.18;
        const xBottom = w / 2 + i * (w / cols) * 2.2;
        ctx.strokeStyle = 'rgba(163,91,255,0.28)';
        ctx.beginPath();
        ctx.moveTo(xTop, horizon);
        ctx.lineTo(xBottom, h);
        ctx.stroke();
      }
      ctx.restore();
      const fade = ctx.createLinearGradient(0, horizon - 2, 0, horizon + 60);
      fade.addColorStop(0, 'rgba(255,61,242,0.6)');
      fade.addColorStop(0.05, 'rgba(255,61,242,0.15)');
      fade.addColorStop(1, 'rgba(5,4,13,0)');
      ctx.fillStyle = fade;
      ctx.fillRect(0, horizon - 2, w, 62);
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      t += Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!document.hidden) draw();
    };

    resize();
    window.addEventListener('resize', resize);
    if (reduced) draw();
    else raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div className="bg-layer" aria-hidden="true">
      <canvas ref={ref} />
      <div className="bg-vignette" />
    </div>
  );
}
