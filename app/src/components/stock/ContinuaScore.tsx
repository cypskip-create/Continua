import { Link } from "react-router-dom";
import { ChevronRight, Star } from "lucide-react";
import { useValuation } from "@/hooks/useValuation";
import { useDeepFundamentals } from "@/components/engine/MoomooF10Desk";
import { valueSignal } from "@/lib/valueSignal";
import { financialNumber } from "@/lib/financialPresentation";
import { RollingNumber } from "@/components/shared/RollingNumber";

export interface ContinuaScores {
  value: number | null;
  growth: number | null;
  health: number | null;
  dividend: number | null;
  risk: number | null;
  position: number | null;
  quality?: number | null;
  overall: number | null;
  evidence?: Record<string, unknown> & {
    coveragePercent?: number;
    confidence?: string;
    reason?: string | null;
    sectorProfile?: string;
  };
}

function valuationStatusLabel(upside: number | null) {
  if (upside == null) return "Fair value pending";
  if (upside >= 15) return "Undervalued";
  if (upside <= -15) return "Overvalued";
  return "Fairly Valued";
}

export function ContinuaScoreCard({
  scores,
  symbol,
  currency = "KES",
}: {
  scores: ContinuaScores;
  symbol?: string;
  currency?: string;
}) {
  const { valuation } = useValuation(symbol);
  const { data: f10 } = useDeepFundamentals(symbol ?? "");
  const signal = valueSignal(valuation);

  const factors = [
    ["Valuation", scores.value],
    ["Growth", scores.growth],
    ["Financial Strength", scores.health],
    ["Quality", scores.quality ?? null],
    ["Dividend Income", scores.dividend],
    ["Risk Resilience", scores.risk],
    ["Momentum", scores.position],
  ] as [string, number | null][];

  const evidence = scores.evidence;
  const valLabel = valuationStatusLabel(signal.upside);

  // Price vs Fair Value visual range gauge
  const gaugeNums = [signal.low, signal.fair, signal.high, signal.price].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0,
  );
  const gMin = gaugeNums.length ? Math.min(...gaugeNums) * 0.9 : 0;
  const gMax = gaugeNums.length ? Math.max(...gaugeNums) * 1.1 : 1;
  const toPct = (v: number | null) =>
    v == null || gMax <= gMin ? 50 : Math.max(3, Math.min(97, ((v - gMin) / (gMax - gMin)) * 100));

  const pillars = [
    { label: "Economic Moat", value: f10?.economicMoat ?? "Pending" },
    { label: "Uncertainty", value: f10?.uncertainty ?? "Pending" },
    { label: "Capital Allocation", value: f10?.capitalAllocation ?? "Not Rated" },
    { label: "Financial Health", value: f10?.financialHealth ?? "Pending" },
  ];

  const bulls = f10?.bullsSay ?? [];
  const bears = f10?.bearsSay ?? [];

  return (
    <section
      aria-label="Continua Score"
      className="rounded-2xl border border-border/70 bg-card p-4 space-y-4"
    >
      {/* Header: clean neutral monochrome */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">
            Continua Score
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <div className="flex items-baseline gap-1">
              <span className="text-3xl font-bold tabular-nums tracking-tight text-foreground">
                {scores.overall ?? "—"}
              </span>
              <span className="text-xs text-muted-foreground">/100</span>
            </div>

            {symbol && (
              <div className="flex flex-col border-l border-border/70 pl-3">
                <div
                  className="flex items-center gap-0.5 text-foreground"
                  role="img"
                  aria-label={
                    signal.stars == null
                      ? "Unrated: insufficient valuation evidence"
                      : `${signal.stars} out of 5 stars`
                  }
                >
                  {Array.from({ length: 5 }, (_, idx) => (
                    <Star
                      key={idx}
                      className={`h-3.5 w-3.5 ${signal.stars != null && idx < signal.stars ? "text-foreground" : "text-muted-foreground/30"}`}
                      fill={signal.stars != null && idx < signal.stars ? "currentColor" : "none"}
                    />
                  ))}
                </div>
                <span className="mt-1 text-[0.6875rem] font-medium text-muted-foreground">
                  {signal.stars != null ? `${signal.stars}-Star · ${valLabel}` : valLabel}
                </span>
              </div>
            )}
          </div>
        </div>

        {symbol && (
          <Link
            to={`/engine?symbol=${encodeURIComponent(symbol)}&tool=Valuation`}
            className="shrink-0 inline-flex items-center gap-0.5 rounded-full border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted/60 transition-colors"
          >
            Full Model <ChevronRight className="h-3 w-3 text-muted-foreground" />
          </Link>
        )}
      </div>

      {/* Price vs Model Fair Value Track — crisp neutral scale */}
      {symbol && signal.fair != null && signal.price != null && (
        <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-2">
          <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
            <div>
              <span className="text-muted-foreground">Model Fair Value: </span>
              <strong className="text-sm text-foreground">
                <RollingNumber value={financialNumber(signal.fair, currency)} />
              </strong>
            </div>
            <span className={`font-semibold ${(signal.upside ?? 0) >= 0 ? "text-bull" : "text-bear"}`}>
              {signal.upside != null
                ? `${signal.upside >= 0 ? "+" : ""}${signal.upside.toFixed(1)}%`
                : "—"}
            </span>
          </div>
          <div className="relative h-2 rounded-full bg-muted">
            {signal.low != null && signal.high != null && (
              <div
                className="absolute top-0 bottom-0 rounded-full bg-foreground/20"
                style={{
                  left: `${toPct(signal.low)}%`,
                  width: `${Math.max(4, toPct(signal.high) - toPct(signal.low))}%`,
                }}
              />
            )}
            <div
              title="Model Fair Value"
              className="absolute top-1/2 -translate-y-1/2 h-3.5 w-0.5 bg-foreground"
              style={{ left: `${toPct(signal.fair)}%` }}
            />
            <div
              title="Current Price"
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full border-2 border-background bg-foreground"
              style={{ left: `${toPct(signal.price)}%` }}
            />
          </div>
          <div className="flex justify-between text-[0.625rem] text-muted-foreground tabular-nums">
            <span>Low {financialNumber(signal.low, currency)}</span>
            <span>Market {financialNumber(signal.price, currency)}</span>
            <span>High {financialNumber(signal.high, currency)}</span>
          </div>
        </div>
      )}

      {/* 4-Pillar Assessment Grid — uniform calm neutral styling */}
      {symbol && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {pillars.map((p) => (
            <div
              key={p.label}
              className="rounded-xl border border-border/60 bg-muted/20 px-3 py-2"
            >
              <p className="text-[0.625rem] text-muted-foreground">{p.label}</p>
              <p className="mt-0.5 text-xs font-semibold text-foreground">{p.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* 7-Factor Breakdown — single restrained monochrome bar */}
      <div className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between text-[0.6875rem] text-muted-foreground">
          <span className="font-semibold text-foreground">Factor Breakdown</span>
          <span className="tabular-nums">
            Coverage {evidence?.coveragePercent ?? "—"}% · {evidence?.confidence ?? "unavailable"}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2">
          {factors.map(([label, value]) => (
            <div key={label} className="space-y-1">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="text-muted-foreground">{label}</span>
                <span className={value == null ? "text-muted-foreground" : "font-semibold text-foreground"}>
                  {value == null ? "Unavailable" : `${value}/100`}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-foreground/75 transition-all"
                  style={{ width: `${value != null ? Math.max(4, Math.min(100, value)) : 0}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Bulls Say / Bears Say — clean neutral cards, no colored background tints */}
      {(bulls.length > 0 || bears.length > 0) && (
        <div className="grid grid-cols-1 gap-2.5 border-t border-border/60 pt-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border/60 bg-muted/15 p-3 space-y-1.5">
            <p className="text-xs font-semibold text-foreground">Bulls Say</p>
            {bulls.length > 0 ? (
              <ul className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                {bulls.slice(0, 3).map((item, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="text-foreground">•</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">No standout positive filing signals recorded yet.</p>
            )}
          </div>
          <div className="rounded-xl border border-border/60 bg-muted/15 p-3 space-y-1.5">
            <p className="text-xs font-semibold text-foreground">Bears Say</p>
            {bears.length > 0 ? (
              <ul className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                {bears.slice(0, 3).map((item, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="text-foreground">•</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">No major filing risk flags triggered from current data.</p>
            )}
          </div>
        </div>
      )}

      <details className="text-xs border-t border-border/50 pt-2.5">
        <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
          Methodology &amp; evidence rules
        </summary>
        <div className="mt-2 space-y-1.5 text-muted-foreground leading-relaxed">
          <p>
            The composite Continua Score requires at least 60% applicable metric coverage, four observed pillars, and
            observed valuation, financial strength, and quality. Unavailable metrics never default to neutral scores.
          </p>
          <p>
            Star ratings come strictly from the canonical Engine fair-value distribution (≥2 agreeing models, fresh
            quote within 7 days). Moat, Financial Health, Capital Allocation, and Uncertainty are derived exclusively
            from multi-year recorded annual filings. Continua Score is independent quantitative research, not licensed
            Morningstar analyst advice.
          </p>
        </div>
      </details>
    </section>
  );
}
