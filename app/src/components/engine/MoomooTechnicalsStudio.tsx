import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  Activity,
  Code2,
  Loader2,
  Play,
  Radar,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  fetchTechnicalSummary,
  fetchMoomooIndicator,
  evaluateMyLangFormula,
  MOOMOO_INDICATOR_CATALOG,
  type MoomooIndicatorType,
} from "@/api/moomooEngine";
import { RollingNumber } from "@/components/shared/RollingNumber";

const MYLANG_PRESETS = [
  {
    name: "MA Golden Cross",
    formula: "MA5: MA(CLOSE, 5);\nMA20: MA(CLOSE, 20);\nSPREAD: MA5 - MA20;",
  },
  {
    name: "Bollinger Squeeze",
    formula: "MID: MA(CLOSE, 20);\nUP: MID + 2 * STD(CLOSE, 20);\nDN: MID - 2 * STD(CLOSE, 20);",
  },
  {
    name: "Momentum Impulse",
    formula: "FAST: EMA(CLOSE, 12);\nSLOW: EMA(CLOSE, 26);\nDIF: FAST - SLOW;",
  },
  {
    name: "Range Breakout",
    formula: "HI20: HHV(HIGH, 20);\nLO20: LLV(LOW, 20);\nPOS: (CLOSE - LO20) / (HI20 - LO20) * 100;",
  },
];

const SERIES_COLORS = [
  "#FF771C",
  "#00A870",
  "#3B82F6",
  "#A855F7",
  "#E02D48",
  "#14B8A6",
];

function ratingColor(rating: string) {
  if (/Strong Buy/i.test(rating)) return "#00A870";
  if (/Buy/i.test(rating)) return "#22C55E";
  if (/Strong Sell/i.test(rating)) return "#E02D48";
  if (/Sell/i.test(rating)) return "#F97316";
  return "#94A3B8";
}

function TechnicalRatingGauge({
  score,
  rating,
  counts,
}: {
  score: number;
  rating: string;
  counts: { buy: number; sell: number; neutral: number };
}) {
  // Engine score is (buy − sell) / votes in [−1, +1]; display on a ±100 scale.
  const scaled = Math.max(-100, Math.min(100, score * 100));
  const angle = (scaled / 100) * 84;
  const color = ratingColor(rating);

  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-border/70 bg-card/60 p-4">
      <div className="relative h-28 w-52">
        <svg viewBox="0 0 200 112" className="h-full w-full overflow-visible" aria-hidden="true">
          {/* Background segmented arc */}
          <path d="M 20 100 A 80 80 0 0 1 52 36" fill="none" stroke="#E02D48" strokeWidth="10" strokeLinecap="round" opacity="0.85" />
          <path d="M 56 33 A 80 80 0 0 1 84 22" fill="none" stroke="#F97316" strokeWidth="10" strokeLinecap="round" opacity="0.85" />
          <path d="M 88 21 A 80 80 0 0 1 112 21" fill="none" stroke="#94A3B8" strokeWidth="10" strokeLinecap="round" opacity="0.7" />
          <path d="M 116 22 A 80 80 0 0 1 144 33" fill="none" stroke="#22C55E" strokeWidth="10" strokeLinecap="round" opacity="0.85" />
          <path d="M 148 36 A 80 80 0 0 1 180 100" fill="none" stroke="#00A870" strokeWidth="10" strokeLinecap="round" opacity="0.85" />
          {/* Needle */}
          <g transform={`translate(100, 100) rotate(${angle})`}>
            <line x1="0" y1="0" x2="0" y2="-66" stroke={color} strokeWidth="3" strokeLinecap="round" />
            <circle cx="0" cy="0" r="6" fill={color} />
            <circle cx="0" cy="0" r="2.5" fill="hsl(var(--background))" />
          </g>
        </svg>
      </div>
      <p className="mt-1 text-base font-bold tracking-tight" style={{ color }}>
        {rating}
      </p>
      <p className="text-[0.6875rem] text-muted-foreground tabular-nums">
        Composite score {scaled >= 0 ? "+" : ""}
        <RollingNumber value={scaled.toFixed(0)} /> / 100
      </p>
      <div className="mt-3 grid w-full grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-bull/10 px-2 py-1.5">
          <p className="text-[0.625rem] text-muted-foreground">Buy</p>
          <p className="text-sm font-bold text-bull tabular-nums">{counts.buy}</p>
        </div>
        <div className="rounded-lg bg-muted/60 px-2 py-1.5">
          <p className="text-[0.625rem] text-muted-foreground">Neutral</p>
          <p className="text-sm font-bold text-foreground tabular-nums">{counts.neutral}</p>
        </div>
        <div className="rounded-lg bg-bear/10 px-2 py-1.5">
          <p className="text-[0.625rem] text-muted-foreground">Sell</p>
          <p className="text-sm font-bold text-bear tabular-nums">{counts.sell}</p>
        </div>
      </div>
    </div>
  );
}

export function MoomooTechnicalsStudio({
  symbol,
  exchange = "NSE",
  currency = "KES",
}: {
  symbol: string;
  exchange?: string;
  currency?: string;
}) {
  const [category, setCategory] = useState<keyof typeof MOOMOO_INDICATOR_CATALOG>("Trend & Overlays");
  const [selectedIndicator, setSelectedIndicator] = useState<MoomooIndicatorType>("BOLL");
  const [indicatorSearch, setIndicatorSearch] = useState("");
  const [period, setPeriod] = useState(20);
  const [showVotes, setShowVotes] = useState(false);

  const summaryQuery = useQuery({
    queryKey: ["continua", "moomoo-tech-summary", exchange, symbol],
    queryFn: () => fetchTechnicalSummary(symbol, exchange),
    staleTime: 60_000,
    retry: 1,
  });

  const indicatorQuery = useQuery({
    queryKey: ["continua", "moomoo-indicator", exchange, symbol, selectedIndicator, period],
    queryFn: () =>
      fetchMoomooIndicator<{
        timestamps: string[];
        values: (number | boolean | null)[] | Record<string, (number | boolean | null)[]>;
        latest: number | Record<string, number | boolean | null> | null;
      }>(symbol, selectedIndicator, { exchange, period }),
    staleTime: 60_000,
    retry: 1,
  });

  const filteredIndicators = useMemo(() => {
    const q = indicatorSearch.trim().toUpperCase();
    if (!q) return MOOMOO_INDICATOR_CATALOG[category];
    return Object.values(MOOMOO_INDICATOR_CATALOG)
      .flat()
      .filter((code) => code.includes(q));
  }, [category, indicatorSearch]);

  // Normalize indicator series for Recharts plotting (last 90 bars)
  const { chartRows, seriesKeys } = useMemo(() => {
    const res = indicatorQuery.data;
    if (!res?.timestamps?.length) return { chartRows: [], seriesKeys: [] as string[] };
    const vals = res.values;
    const keys: string[] = [];
    const seriesMap: Record<string, (number | boolean | null)[]> = {};
    if (Array.isArray(vals)) {
      keys.push(selectedIndicator);
      seriesMap[selectedIndicator] = vals;
    } else if (vals && typeof vals === "object") {
      for (const [k, arr] of Object.entries(vals)) {
        if (Array.isArray(arr) && arr.some((x) => typeof x === "number" && Number.isFinite(x))) {
          keys.push(k);
          seriesMap[k] = arr;
        }
      }
    }
    const start = Math.max(0, res.timestamps.length - 90);
    const rows = [];
    for (let i = start; i < res.timestamps.length; i++) {
      const row: Record<string, string | number | null> = {
        date: String(res.timestamps[i]).slice(0, 10),
      };
      let hasAny = false;
      for (const k of keys.slice(0, 6)) {
        const raw = seriesMap[k]?.[i];
        const num = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
        row[k] = num;
        if (num !== null) hasAny = true;
      }
      if (hasAny) rows.push(row);
    }
    return { chartRows: rows, seriesKeys: keys.slice(0, 6) };
  }, [indicatorQuery.data, selectedIndicator]);

  const summary = summaryQuery.data;
  const activeSignals = summary?.signals?.activeSignals ?? [];
  const candlestickPatterns = (summary?.patterns?.candlestickPatterns ?? []) as Array<{
    id?: string;
    label?: string;
    bias?: string;
    timestamp?: string;
  }>;
  const chartPatterns = (summary?.patterns?.chartPatterns ?? []) as Array<{
    id?: string;
    label?: string;
    bias?: string;
    timestamp?: string;
  }>;

  return (
    <div className="space-y-6">
      {/* Section 1: Technical Rating Gauge & Quant Signals */}
      <section className="space-y-4 rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-5" aria-label="Moomoo Technical Rating and Signals">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-[#FF771C]">
              Moomoo Technical Engine
            </p>
            <h3 className="text-base font-bold tracking-tight">
              Technical Rating, Signals &amp; Pattern Radar · {symbol}
            </h3>
          </div>
          {summary?.timestamp && (
            <span className="text-[0.6875rem] text-muted-foreground tabular-nums">
              Close {currency} {summary.close.toFixed(2)} · {summary.timestamp.slice(0, 10)}
            </span>
          )}
        </div>

        {summaryQuery.isLoading ? (
          <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-[#FF771C]" />
            Computing technical summary, 26 quant signals &amp; candlestick patterns…
          </div>
        ) : summaryQuery.isError ? (
          <p className="text-xs text-muted-foreground">
            Technical summary requires recorded daily candles for {symbol}.
          </p>
        ) : summary ? (
          <>
            <div className="grid gap-4 md:grid-cols-12">
              <div className="md:col-span-5">
                <TechnicalRatingGauge
                  score={summary.score}
                  rating={summary.rating}
                  counts={summary.counts}
                />
              </div>
              <div className="flex flex-col justify-between gap-3 md:col-span-7">
                {/* MA vs Oscillators split */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-border/60 bg-background/70 p-3">
                    <p className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
                      Moving Averages
                    </p>
                    <p
                      className="mt-1 text-sm font-bold"
                      style={{ color: ratingColor(summary.movingAverages.rating) }}
                    >
                      {summary.movingAverages.rating}
                    </p>
                    <p className="mt-1 text-[0.6875rem] text-muted-foreground tabular-nums">
                      {summary.movingAverages.buy}B · {summary.movingAverages.neutral}N ·{" "}
                      {summary.movingAverages.sell}S
                    </p>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-background/70 p-3">
                    <p className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
                      Oscillators
                    </p>
                    <p
                      className="mt-1 text-sm font-bold"
                      style={{ color: ratingColor(summary.oscillators.rating) }}
                    >
                      {summary.oscillators.rating}
                    </p>
                    <p className="mt-1 text-[0.6875rem] text-muted-foreground tabular-nums">
                      {summary.oscillators.buy}B · {summary.oscillators.neutral}N ·{" "}
                      {summary.oscillators.sell}S
                    </p>
                  </div>
                </div>

                {/* Active Quant Signals */}
                <div className="rounded-xl border border-border/60 bg-background/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold">
                      <Radar className="h-3.5 w-3.5 text-[#FF771C]" />
                      Active Quant Signals ({activeSignals.length})
                    </p>
                    <span className="text-[0.625rem] text-muted-foreground tabular-nums">
                      {summary.signals.bullishCount} bullish · {summary.signals.bearishCount} bearish
                    </span>
                  </div>
                  {activeSignals.length ? (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {activeSignals.map((sig) => (
                        <span
                          key={sig.id}
                          title={sig.description}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[0.6875rem] font-medium ${
                            sig.bias === "bullish"
                              ? "border-bull/40 bg-bull/10 text-bull"
                              : sig.bias === "bearish"
                                ? "border-bear/40 bg-bear/10 text-bear"
                                : "border-border bg-muted/50 text-muted-foreground"
                          }`}
                        >
                          {sig.bias === "bullish" ? (
                            <TrendingUp className="h-3 w-3" />
                          ) : sig.bias === "bearish" ? (
                            <TrendingDown className="h-3 w-3" />
                          ) : null}
                          {sig.label}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">
                      No crossover, divergence, or breakout trigger fired on the latest recorded bar.
                    </p>
                  )}
                </div>

                {/* Candlestick & Chart Patterns */}
                <div className="rounded-xl border border-border/60 bg-background/70 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold">
                    <Sparkles className="h-3.5 w-3.5 text-[#FF771C]" />
                    Candlestick &amp; Chart Patterns ({candlestickPatterns.length + chartPatterns.length})
                  </p>
                  {candlestickPatterns.length + chartPatterns.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {[...candlestickPatterns, ...chartPatterns].slice(0, 8).map((p, idx) => (
                        <span
                          key={`${p.id ?? p.label ?? "pattern"}-${idx}`}
                          className={`rounded-md border px-2 py-0.5 text-[0.6875rem] font-medium ${
                            p.bias === "bullish"
                              ? "border-bull/35 bg-bull/10 text-bull"
                              : p.bias === "bearish"
                                ? "border-bear/35 bg-bear/10 text-bear"
                                : "border-border bg-muted/40 text-foreground"
                          }`}
                        >
                          {String(p.label ?? "Pattern")}
                          {p.timestamp ? ` · ${String(p.timestamp).slice(5, 10)}` : ""}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">
                      No classical candlestick or multi-bar chart formation detected in the recent 60-session window.
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowVotes((v) => !v)}
                className="text-xs font-semibold text-[#FF771C] hover:underline"
              >
                {showVotes ? "Hide component votes ↑" : "Inspect individual MA & oscillator votes ↓"}
              </button>
              {showVotes && (
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  {[
                    ["Moving Averages", summary.movingAverages.items],
                    ["Oscillators", summary.oscillators.items],
                  ].map(([title, items]) => (
                    <div key={title as string} className="overflow-x-auto rounded-xl border border-border/60">
                      <table className="w-full text-xs tabular-nums" style={{ minWidth: "260px" }}>
                        <thead className="bg-muted/40 text-[0.625rem] uppercase text-muted-foreground">
                          <tr>
                            <th className="px-3 py-2 text-left">{title as string}</th>
                            <th className="px-3 py-2 text-right">Value</th>
                            <th className="px-3 py-2 text-right">Signal</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/50">
                          {(items as Array<{ name: string; value: number; action: string }>).map((row) => (
                            <tr key={row.name}>
                              <td className="px-3 py-2 font-medium">{row.name}</td>
                              <td className="px-3 py-2 text-right">
                                {Number.isFinite(row.value) ? row.value.toFixed(2) : "—"}
                              </td>
                              <td
                                className="px-3 py-2 text-right font-semibold"
                                style={{ color: ratingColor(row.action) }}
                              >
                                {row.action.charAt(0).toUpperCase() + row.action.slice(1)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : null}
      </section>

      {/* Section 2: 78-Indicator Moomoo Catalog Explorer */}
      <section className="space-y-4 rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-5" aria-label="78 Moomoo Indicators Explorer">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-[#FF771C]">
              78-Indicator .ftindex Catalog
            </p>
            <h3 className="flex items-center gap-2 text-base font-bold tracking-tight">
              <Activity className="h-4 w-4 text-[#FF771C]" />
              Interactive Indicator Explorer
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="search"
                value={indicatorSearch}
                onChange={(e) => setIndicatorSearch(e.target.value)}
                placeholder="Filter e.g. KDJ, ICH, SQUEEZE…"
                aria-label="Filter indicators"
                className="h-8 w-44 rounded-lg border border-border bg-background pl-8 pr-2.5 text-xs"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              Period
              <input
                type="number"
                min={2}
                max={200}
                value={period}
                onChange={(e) => setPeriod(Math.max(2, Math.min(200, Number(e.target.value) || 14)))}
                className="h-8 w-16 rounded-lg border border-border bg-background px-2 text-xs text-foreground tabular-nums"
              />
            </label>
          </div>
        </div>

        {/* Category tabs */}
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Indicator categories">
          {(Object.keys(MOOMOO_INDICATOR_CATALOG) as Array<keyof typeof MOOMOO_INDICATOR_CATALOG>).map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={category === cat && !indicatorSearch.trim()}
              onClick={() => {
                setCategory(cat);
                setIndicatorSearch("");
              }}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                category === cat && !indicatorSearch.trim()
                  ? "bg-[#FF771C] text-white"
                  : "bg-muted/60 text-muted-foreground hover:text-foreground"
              }`}
            >
              {cat} ({MOOMOO_INDICATOR_CATALOG[cat].length})
            </button>
          ))}
        </div>

        {/* Indicator chips */}
        <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-border/50 bg-background/60 p-2.5">
          {filteredIndicators.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setSelectedIndicator(code)}
              className={`rounded-md border px-2.5 py-1 text-[0.6875rem] font-semibold tracking-wide transition-colors ${
                selectedIndicator === code
                  ? "border-[#FF771C] bg-[#FF771C]/15 text-[#FF771C]"
                  : "border-border/70 bg-background text-muted-foreground hover:text-foreground"
              }`}
            >
              {code}
            </button>
          ))}
        </div>

        {/* Selected indicator readout & chart */}
        <div className="rounded-xl border border-border/60 bg-background/80 p-3.5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold">
              {selectedIndicator} ({period}) · {symbol}
            </span>
            {indicatorQuery.data?.latest != null && (
              <div className="flex flex-wrap gap-2 text-[0.6875rem] tabular-nums">
                {typeof indicatorQuery.data.latest === "number" ? (
                  <span className="rounded-md bg-muted/70 px-2 py-0.5 font-semibold">
                    Latest: {indicatorQuery.data.latest.toFixed(3)}
                  </span>
                ) : typeof indicatorQuery.data.latest === "object" ? (
                  Object.entries(indicatorQuery.data.latest)
                    .slice(0, 5)
                    .map(([k, v], i) => (
                      <span
                        key={k}
                        className="rounded-md bg-muted/70 px-2 py-0.5 font-semibold"
                        style={{ color: SERIES_COLORS[i % SERIES_COLORS.length] }}
                      >
                        {k}: {typeof v === "number" ? v.toFixed(2) : String(v ?? "—")}
                      </span>
                    ))
                ) : null}
              </div>
            )}
          </div>

          {indicatorQuery.isLoading ? (
            <div className="flex h-48 items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-[#FF771C]" />
              Calculating {selectedIndicator}…
            </div>
          ) : chartRows.length >= 2 ? (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 4" vertical={false} />
                  <XAxis
                    dataKey="date"
                    minTickGap={40}
                    tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    width={46}
                    domain={["auto", "auto"]}
                    tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "hsl(var(--popover))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: "8px",
                      fontSize: "11px",
                    }}
                  />
                  {seriesKeys.map((key, idx) => (
                    <Line
                      key={key}
                      type="monotone"
                      dataKey={key}
                      stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                      strokeWidth={1.75}
                      dot={false}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-10 text-center text-xs text-muted-foreground">
              Not enough daily bars to plot {selectedIndicator}({period}) for {symbol}.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

export function MyLangFormulaStudio({
  symbol,
  exchange = "NSE",
}: {
  symbol: string;
  exchange?: string;
}) {
  const [formula, setFormula] = useState(MYLANG_PRESETS[0].formula);

  const runMutation = useMutation({
    mutationFn: () => evaluateMyLangFormula(symbol, formula, {}, exchange),
  });

  const chartData = useMemo(() => {
    const data = runMutation.data;
    if (!data?.timestamps?.length || !data.outputs?.length) return [];
    const start = Math.max(0, data.timestamps.length - 90);
    const rows = [];
    for (let i = start; i < data.timestamps.length; i++) {
      const row: Record<string, string | number | null> = {
        date: String(data.timestamps[i]).slice(0, 10),
      };
      let valid = false;
      for (const out of data.outputs.slice(0, 5)) {
        const v = out.values[i];
        row[out.name] = typeof v === "number" && Number.isFinite(v) ? v : null;
        if (row[out.name] !== null) valid = true;
      }
      if (valid) rows.push(row);
    }
    return rows;
  }, [runMutation.data]);

  return (
    <section className="space-y-4 rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-5" aria-label="MyLang Formula Script Studio">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-[#FF771C]">
            Moomoo Indicator Formula Language
          </p>
          <h3 className="flex items-center gap-2 text-base font-bold tracking-tight">
            <Code2 className="h-4 w-4 text-[#FF771C]" />
            MyLang Custom Formula Studio · {symbol}
          </h3>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {MYLANG_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => setFormula(preset.formula)}
              className="rounded-full border border-border/80 bg-background px-2.5 py-1 text-[0.6875rem] font-medium hover:border-[#FF771C] hover:text-[#FF771C]"
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Write custom technical indicators using Moomoo-compatible MyLang functions:
        <code className="mx-1 rounded bg-muted px-1 py-0.5 text-[0.6875rem]">
          MA, EMA, SMA, STD, REF, HHV, LLV, CROSS, SUM, ABS, MAX, MIN, IF
        </code>
        over <code className="rounded bg-muted px-1 py-0.5 text-[0.6875rem]">OPEN, HIGH, LOW, CLOSE, VOL</code>.
        Use <code className="rounded bg-muted px-1 py-0.5 text-[0.6875rem]">:=</code> for hidden helpers and{" "}
        <code className="rounded bg-muted px-1 py-0.5 text-[0.6875rem]">:</code> for plotted outputs.
      </p>

      <div className="space-y-2.5">
        <textarea
          aria-label="MyLang formula script"
          value={formula}
          onChange={(e) => setFormula(e.target.value)}
          rows={5}
          spellCheck={false}
          className="w-full rounded-xl border border-border bg-background/95 p-3 font-mono text-xs leading-relaxed text-foreground focus:border-[#FF771C] focus:outline-none"
        />
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={runMutation.isPending || !formula.trim()}
            onClick={() => runMutation.mutate()}
            className="inline-flex items-center gap-2 rounded-full bg-[#FF771C] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {runMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            Run Formula on {symbol}
          </button>
          {runMutation.data && (
            <span className="text-[0.6875rem] text-muted-foreground tabular-nums">
              {runMutation.data.outputs.length} output series · {runMutation.data.timestamps.length} bars
            </span>
          )}
        </div>
      </div>

      {runMutation.isError && (
        <p role="alert" className="rounded-lg border border-bear/40 bg-bear/10 px-3 py-2 text-xs text-bear">
          {runMutation.error instanceof Error
            ? runMutation.error.message
            : "Formula evaluation failed. Check syntax and function names."}
        </p>
      )}

      {runMutation.data && (
        <div className="space-y-3 rounded-xl border border-border/60 bg-background/80 p-3.5">
          <div className="flex flex-wrap gap-2">
            {runMutation.data.outputs.map((out, idx) => (
              <div
                key={out.name}
                className="rounded-lg border border-border/60 bg-card/70 px-3 py-1.5 text-xs tabular-nums"
              >
                <span
                  className="font-bold"
                  style={{ color: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                >
                  {out.name}
                </span>
                <span className="ml-2 font-semibold text-foreground">
                  {out.latest != null ? out.latest.toFixed(4) : "—"}
                </span>
              </div>
            ))}
          </div>

          {chartData.length >= 2 && (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 4" vertical={false} />
                  <XAxis
                    dataKey="date"
                    minTickGap={40}
                    tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    width={48}
                    domain={["auto", "auto"]}
                    tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "hsl(var(--popover))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: "8px",
                      fontSize: "11px",
                    }}
                  />
                  {runMutation.data.outputs.slice(0, 5).map((out, idx) => (
                    <Line
                      key={out.name}
                      type="monotone"
                      dataKey={out.name}
                      stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                      strokeWidth={1.75}
                      dot={false}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
