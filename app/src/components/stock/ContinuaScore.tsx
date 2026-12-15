import { Link } from "react-router-dom";
import { ShieldCheck, Star, TrendingDown, TrendingUp, ChevronRight, Sparkles } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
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

const scoreTone = (n: number | null) =>
  n == null ? "text-muted-foreground" : n >= 70 ? "text-bull" : n >= 45 ? "text-primary" : "text-bear";

const barTone = (n: number | null) =>
  n == null ? "bg-muted-foreground/30" : n >= 70 ? "bg-bull" : n >= 45 ? "bg-primary" : "bg-bear";

function gradeTone(grade: string | null | undefined) {
  if (!grade) return "text-muted-foreground bg-muted/40 border-border/50";
  if (/Wide|Strong|Exemplary|Low/i.test(grade)) return "text-bull bg-bull/10 border-bull/25";
  if (/Narrow|Moderate|Standard|Medium/i.test(grade)) return "text-primary bg-primary/10 border-primary/25";
  if (/Weak|Poor|Very High|Extreme/i.test(grade)) return "text-bear bg-bear/10 border-bear/25";
  return "text-muted-foreground bg-muted/40 border-border/50";
}

function valuationStatusLabel(upside: number | null) {
  if (upside == null) return { label: "Fair value pending", cls: "text-muted-foreground bg-muted/50" };
  if (upside >= 15) return { label: "Undervalued", cls: "text-bull bg-bull/12" };
  if (upside <= -15) return { label: "Overvalued", cls: "text-bear bg-bear/12" };
  return { label: "Fairly Valued", cls: "text-primary bg-primary/12" };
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
  const valStatus = valuationStatusLabel(signal.upside);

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
    <Card className="overflow-hidden border-border/70 bg-card shadow-none">
      <CardContent className="p-4 space-y-4">
        {/* Top Moomoo Morningstar-Style Header: Rating + C-Score */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <p className="text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-primary">
                Continua Score · Quantitative Research
              </p>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {/* Composite C-Score */}
              <div className="flex items-baseline gap-1">
                <span className={`text-3xl font-extrabold tabular-nums tracking-tight ${scoreTone(scores.overall)}`}>
                  {scores.overall ?? "—"}
                </span>
                <span className="text-xs font-medium text-muted-foreground">/100</span>
              </div>

              {/* 5-Star Canonical Engine Valuation Signal */}
              {symbol && (
                <div className="flex flex-col border-l border-border/70 pl-3">
                  <div
                    className="flex items-center gap-0.5 text-amber-500"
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
                        className={`h-4 w-4 ${signal.stars == null ? "text-muted-foreground/30" : ""}`}
                        fill={signal.stars != null && idx < signal.stars ? "currentColor" : "none"}
                      />
                    ))}
                  </div>
                  <span className={`mt-1 inline-block w-fit rounded-full px-2 py-0.5 text-[0.625rem] font-semibold ${valStatus.cls}`}>
                    {signal.stars != null ? `${signal.stars}-Star · ${valStatus.label}` : valStatus.label}
                  </span>
                </div>
              )}
            </div>
          </div>

          {symbol && (
            <Link
              to={`/engine?symbol=${encodeURIComponent(symbol)}&tool=Valuation`}
              className="shrink-0 inline-flex items-center gap-0.5 rounded-full bg-primary/12 px-2.5 py-1 text-[0.6875rem] font-semibold text-primary hover:bg-primary/20 transition-colors"
            >
              Full Model <ChevronRight className="h-3 w-3" />
            </Link>
          )}
        </div>

        {/* Fair Value vs Market Price Track (Moomoo Morningstar Style) */}
        {symbol && signal.fair != null && signal.price != null && (
          <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-2.5">
            <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
              <div>
                <span className="text-muted-foreground">Model Fair Value: </span>
                <strong className="text-sm text-foreground">
                  <RollingNumber value={financialNumber(signal.fair, currency)} />
                </strong>
              </div>
              <span className={`font-bold ${(signal.upside ?? 0) >= 0 ? "text-bull" : "text-bear"}`}>
                {signal.upside != null
                  ? `${signal.upside >= 0 ? "+" : ""}${signal.upside.toFixed(1)}% ${signal.upside >= 0 ? "Discount" : "Premium"}`
                  : "—"}
              </span>
            </div>
            <div className="relative h-2.5 rounded-full bg-gradient-to-r from-bull/35 via-primary/25 to-bear/35">
              {signal.low != null && signal.high != null && (
                <div
                  className="absolute top-0 bottom-0 rounded-full bg-primary/35"
                  style={{
                    left: `${toPct(signal.low)}%`,
                    width: `${Math.max(4, toPct(signal.high) - toPct(signal.low))}%`,
                  }}
                />
              )}
              <div
                title="Model Fair Value"
                className="absolute top-1/2 -translate-y-1/2 h-4 w-1 rounded-full bg-primary"
                style={{ left: `${toPct(signal.fair)}%` }}
              />
              <div
                title="Current Price"
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3.5 w-3.5 rounded-full border-2 border-background bg-foreground shadow"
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

        {/* Moomoo 4-Pillar Fundamental Assessment Grid */}
        {symbol && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {pillars.map((p) => (
              <div
                key={p.label}
                className={`rounded-xl border px-2.5 py-2 ${gradeTone(p.value)}`}
              >
                <p className="text-[0.6rem] font-medium uppercase tracking-wide opacity-80">
                  {p.label}
                </p>
                <p className="mt-0.5 text-xs font-bold flex items-center gap-1">
                  {p.label === "Economic Moat" && <ShieldCheck className="h-3 w-3 shrink-0" />}
                  {p.value}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* 7-Factor Quantitative Breakdown */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[0.6875rem] text-muted-foreground">
            <span className="font-semibold text-foreground">Factor Breakdown</span>
            <span className="tabular-nums">
              Coverage {evidence?.coveragePercent ?? "—"}% · {evidence?.confidence ?? "unavailable"} ·{" "}
              {evidence?.sectorProfile ?? "general"}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2">
            {factors.map(([label, value]) => (
              <div key={label} className="space-y-1">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="text-muted-foreground">{label}</span>
                  <span className={`font-bold ${scoreTone(value)}`}>
                    {value == null ? "Unavailable" : `${value}/100`}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                  <div
                    className={`h-full rounded-full transition-all ${barTone(value)}`}
                    style={{ width: `${value != null ? Math.max(4, Math.min(100, value)) : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Bulls Say / Bears Say (Observed Filing Highlights) */}
        {(bulls.length > 0 || bears.length > 0) && (
          <div className="grid grid-cols-1 gap-2.5 border-t border-border/60 pt-3 sm:grid-cols-2">
            <div className="rounded-xl border border-bull/20 bg-bull/5 p-3 space-y-1.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-bull">
                <TrendingUp className="h-3.5 w-3.5" /> Bulls Say
              </p>
              {bulls.length > 0 ? (
                <ul className="space-y-1 text-[0.7rem] leading-relaxed text-foreground/90">
                  {bulls.slice(0, 3).map((item, i) => (
                    <li key={i} className="flex gap-1.5">
                      <span className="text-bull font-bold">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[0.7rem] text-muted-foreground">No standout positive filing signals recorded yet.</p>
              )}
            </div>
            <div className="rounded-xl border border-bear/20 bg-bear/5 p-3 space-y-1.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-bear">
                <TrendingDown className="h-3.5 w-3.5" /> Bears Say
              </p>
              {bears.length > 0 ? (
                <ul className="space-y-1 text-[0.7rem] leading-relaxed text-foreground/90">
                  {bears.slice(0, 3).map((item, i) => (
                    <li key={i} className="flex gap-1.5">
                      <span className="text-bear font-bold">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[0.7rem] text-muted-foreground">No major filing risk flags triggered from current data.</p>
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
      </CardContent>
    </Card>
  );
}
