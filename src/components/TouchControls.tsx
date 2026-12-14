import { useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Zap } from 'lucide-react';

interface Props {
  side: 'left' | 'right';
  dashReady: number;
  enabled: boolean;
  onMove: (x: number, y: number) => void;
  onDash: () => void;
}

const RADIUS = 56;
const DEADZONE = 0.12;

/** Floating virtual joystick (appears where you touch) plus a large dash button. */
export function TouchControls({ side, dashReady, enabled, onMove, onDash }: Props) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<number | null>(null);
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const local = (e: RPointerEvent) => {
    const rect = zoneRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const update = (dx: number, dy: number) => {
    const d = Math.hypot(dx, dy);
    if (d > RADIUS) {
      dx = (dx / d) * RADIUS;
      dy = (dy / d) * RADIUS;
    }
    setKnob({ x: dx, y: dy });
    const m = Math.min(1, d / RADIUS);
    if (m < DEADZONE) onMove(0, 0);
    else {
      const scaled = (m - DEADZONE) / (1 - DEADZONE);
      onMove((dx / (Math.hypot(dx, dy) || 1)) * scaled, (dy / (Math.hypot(dx, dy) || 1)) * scaled);
    }
  };

  const onDown = (e: RPointerEvent) => {
    if (!enabled || pointer.current !== null) return;
    e.preventDefault();
    pointer.current = e.pointerId;
    zoneRef.current?.setPointerCapture(e.pointerId);
    setOrigin(local(e));
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  const onMoveEvt = (e: RPointerEvent) => {
    if (pointer.current !== e.pointerId || !origin) return;
    const p = local(e);
    update(p.x - origin.x, p.y - origin.y);
  };

  const onUp = (e: RPointerEvent) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    setOrigin(null);
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  const ready = dashReady >= 1;

  return (
    <>
      <div
        ref={zoneRef}
        className={`joy-zone ${side}`}
        onPointerDown={onDown}
        onPointerMove={onMoveEvt}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
        aria-label="Movement joystick: touch and drag to move"
        role="application"
      >
        <div
          className={`joy-base ${origin ? 'active' : 'idle'}`}
          style={origin ? { left: origin.x, top: origin.y } : undefined}
        >
          <div className="joy-knob" style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }} />
        </div>
        {!origin && <span className="joy-hint">Drag here to move</span>}
      </div>
      <button
        type="button"
        className={`dash-btn ${side === 'left' ? 'right' : 'left'} ${ready ? 'ready' : ''}`}
        style={{ ['--charge' as string]: `${Math.round(dashReady * 360)}deg` }}
        onPointerDown={(e) => {
          e.preventDefault();
          if (enabled) onDash();
        }}
        onContextMenu={(e) => e.preventDefault()}
        aria-label="Dash"
      >
        <Zap size={30} />
        <span>DASH</span>
      </button>
    </>
  );
}
