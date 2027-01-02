import { useEffect, useState } from 'react';

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

function parseDigit(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const n = Number(trimmed);
  return Number.isInteger(n) && n >= 0 && n <= 9 ? n : fallback;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

/** GPU-composited vertical digit strip: runs on the compositor thread with
 * zero JavaScript per animation frame and no runtime spring library overhead. */
export function RollingDigit({ old, digit }: { old: string; digit: string; down: boolean }) {
  const target = parseDigit(digit, 0);
  const initial = parseDigit(old, target);
  const [reduced] = useState(prefersReducedMotion);
  const [active, setActive] = useState(reduced ? target : initial);

  useEffect(() => {
    if (reduced) {
      setActive(target);
      return;
    }
    if (active === target) return;
    const raf = window.requestAnimationFrame(() => setActive(target));
    return () => window.cancelAnimationFrame(raf);
  }, [active, reduced, target]);

  if (reduced) return <>{digit}</>;
  return (
    <span className="rolling-wheel">
      <span
        className="rolling-wheel-strip"
        style={{ transform: `translate3d(0, -${active * 10}%, 0)` }}
      >
        {DIGITS.map((d) => (
          <span key={d} className="rolling-wheel-glyph">
            {d}
          </span>
        ))}
      </span>
    </span>
  );
}

