import { RollingNumber } from "@/components/shared/RollingNumber";

interface SemiGaugeProps {
  label: string;
  value: number | null; // percentage points (e.g. 31.91 for 31.91%)
  industryValue: number | null; // percentage points
  max?: number;
  companyLabel?: string;
}

/** The ROE/ROA/ROCE semicircle speedometer gauge — needle position from 0 to
 *  effectiveMax, red/amber/green arc, company needle vs optional industry
 *  reference marker. Used wherever Continua has a real point-in-time ratio. */
export function SemiGauge({ label, value, industryValue, max = 40, companyLabel = "Company" }: SemiGaugeProps) {
  const safeVal = value != null && Number.isFinite(value) ? value : null;
  const safeInd = industryValue != null && Number.isFinite(industryValue) ? industryValue : null;
  const highest = Math.max(max, safeVal ?? 0, safeInd ?? 0);
  const effectiveMax = highest > max ? Math.ceil(highest / 10) * 10 : max;

  const toCoords = (pctVal: number, radius: number) => {
    const clamped = Math.max(0, Math.min(effectiveMax, pctVal));
    const rad = ((clamped / effectiveMax) * 180 * Math.PI) / 180;
    return {
      x: 100 - radius * Math.cos(rad),
      y: 96 - radius * Math.sin(rad),
    };
  };

  const cx = 100;
  const cy = 96;
  const needleTip = safeVal != null ? toCoords(safeVal, 68) : null;
  const indInner = safeInd != null ? toCoords(safeInd, 71) : null;
  const indOuter = safeInd != null ? toCoords(safeInd, 87) : null;
  const gradId = `semigauge-${label.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <div className="py-1">
      <svg viewBox="0 0 200 116" className="w-full max-w-[230px] mx-auto overflow-visible" role="img" aria-label={`${label} gauge ${safeVal != null ? `${safeVal.toFixed(2)}%` : "unavailable"}`}>
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ef4444" />
            <stop offset="50%" stopColor="#eab308" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
        {/* Background track */}
        <path d="M 22 96 A 78 78 0 0 1 178 96" stroke="hsl(var(--muted))" strokeWidth="11" fill="none" strokeLinecap="round" opacity="0.55" />
        {/* Colored arc */}
        <path d="M 22 96 A 78 78 0 0 1 178 96" stroke={`url(#${gradId})`} strokeWidth="10" fill="none" strokeLinecap="round" />
        {/* Scale labels */}
        <text x="18" y="112" fontSize="9" fill="hsl(var(--muted-foreground))" textAnchor="middle">0%</text>
        <text x="100" y="11" fontSize="9" fill="hsl(var(--muted-foreground))" textAnchor="middle">{Math.round(effectiveMax / 2)}%</text>
        <text x="182" y="112" fontSize="9" fill="hsl(var(--muted-foreground))" textAnchor="middle">{effectiveMax}%</text>
        {/* Industry benchmark marker */}
        {indInner && indOuter && (
          <line
            x1={indInner.x}
            y1={indInner.y}
            x2={indOuter.x}
            y2={indOuter.y}
            stroke="hsl(var(--primary))"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        )}
        {/* Company needle */}
        {needleTip && (
          <>
            <line
              x1={cx}
              y1={cy}
              x2={needleTip.x}
              y2={needleTip.y}
              stroke="hsl(var(--foreground))"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <circle cx={cx} cy={cy} r="5.5" fill="hsl(var(--foreground))" />
            <circle cx={cx} cy={cy} r="2.2" fill="hsl(var(--background))" />
          </>
        )}
      </svg>
      <div className="text-center -mt-1">
        <p className="text-sm font-bold">{label}</p>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 mt-1">
          <span className="text-[0.6875rem] whitespace-nowrap">
            <span className="text-primary font-semibold">{companyLabel}</span>{" "}
            <RollingNumber value={safeVal != null ? `${safeVal.toFixed(2)}%` : "—"} />
          </span>
          <span className="text-[0.6875rem] text-muted-foreground whitespace-nowrap">
            Industry <RollingNumber value={safeInd != null ? `${safeInd.toFixed(2)}%` : "—"} />
          </span>
        </div>
      </div>
    </div>
  );
}
