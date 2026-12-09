import { useRef, useState } from 'react';

interface VirtualJoystickProps {
  onChange: (x: number, y: number) => void;
}

const OUTER_RADIUS = 52;
const KNOB_MAX = 36;

export function VirtualJoystick({ onChange }: VirtualJoystickProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [active, setActive] = useState(false);

  const updateFromClientPoint = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > KNOB_MAX) {
      dx = (dx / dist) * KNOB_MAX;
      dy = (dy / dist) * KNOB_MAX;
    }

    setKnob({ x: dx, y: dy });
    onChange(dx / KNOB_MAX, dy / KNOB_MAX);
  };

  const resetStick = () => {
    pointerIdRef.current = null;
    setActive(false);
    setKnob({ x: 0, y: 0 });
    onChange(0, 0);
  };

  return (
    <div
      ref={baseRef}
      role="application"
      aria-label="Virtual Flight Stick"
      onPointerDown={(e) => {
        e.stopPropagation();
        pointerIdRef.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        setActive(true);
        updateFromClientPoint(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.stopPropagation();
        updateFromClientPoint(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.stopPropagation();
        resetStick();
      }}
      onPointerCancel={() => resetStick()}
      style={{ width: OUTER_RADIUS * 2, height: OUTER_RADIUS * 2 }}
      className={`relative rounded-full border backdrop-blur-md transition-colors touch-none cursor-grab active:cursor-grabbing ${
        active
          ? 'border-cyan-400/80 bg-cyan-950/40 shadow-lg shadow-cyan-500/25'
          : 'border-white/20 bg-slate-950/45'
      }`}
    >
      <div className="pointer-events-none absolute inset-3 rounded-full border border-dashed border-white/15" />
      <div
        style={{
          transform: `translate(${knob.x}px, ${knob.y}px)`,
        }}
        className={`pointer-events-none absolute left-1/2 top-1/2 -ml-5 -mt-5 h-10 w-10 rounded-full border transition-colors ${
          active
            ? 'border-cyan-200 bg-cyan-400/80 shadow-md shadow-cyan-400/50'
            : 'border-cyan-300/60 bg-slate-200/30'
        }`}
      />
    </div>
  );
}
