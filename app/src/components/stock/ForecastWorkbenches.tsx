import { RollingNumber } from "@/components/shared/RollingNumber";
import { useMemo, useState } from "react";
import { ToolHelp } from "@/components/shared/ToolHelp";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, XAxis, YAxis } from "recharts";
import { InlineChartContainer as ResponsiveContainer, InlineChartTooltip as Tooltip } from "@/components/charts/InlineChart";
import { historicalApi } from "@/api/historicalApi";
import { useStockFinancials } from "@/hooks/useStockFinancials";
import { useResearch } from "@/hooks/useResearch";
import { useValuation } from "@/hooks/useValuation";
import { useMarketBenchmark } from "@/hooks/useMarketBenchmark";
import { useDividendHistory } from "@/hooks/useDividendHistory";
import { financialNumber, financialPercent, finiteFinancial } from "@/lib/financialPresentation";
import { financialScenario, growthResearch, priceRiskResearch } from "@/lib/forecastResearch";
import { valueSignal } from "@/lib/valueSignal";

const inputClass = "ml-2 w-20 rounded-md border border-border bg-background px-2 py-1.5 text-xs";

export function ResearchNumber({
  label,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      <span>{label}</span>
      <input
        aria-label={label}
        type="number"
        step="any"
        className={inputClass}
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(Math.max(min, Math.min(max, Number(e.target.value) || 0)))}
      />
    </label>
  );
}

export function ResearchTable({ headers, rows }: { headers: string[]; rows: (string | number)[][] }) {
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="w-full text-xs sm:text-sm tabular-nums">
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={h} className={`p-2 whitespace-nowrap font-semibold text-muted-foreground ${i ? "text-right" : "text-left"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t border-border/70">
              {row.map((v, j) => (
                <td key={j} className={`p-2 ${j ? "text-right whitespace-nowrap" : "text-left"}`}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="py-3 text-sm text-muted-foreground">No matching sourced observations.</p>}
    </div>
  );
}

function ResearchChart({
  data,
  x,
  series,
  label,
  percent = false,
}: {
  data: object[];
  x: string;
  series: { key: string; label: string; color: string }[];
  label: string;
  percent?: boolean;
}) {
  return (
    <div className="h-56 min-w-0" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 4" />
          <XAxis dataKey={x} minTickGap={40} tick={{ fontSize: "0.625rem" }} />
          <YAxis
            width={52}
            tick={{ fontSize: "0.625rem" }}
            tickFormatter={(v) => (percent ? `${Number(v).toFixed(0)}%` : financialNumber(v))}
          />
          <Tooltip
            formatter={(v: number) => (percent ? financialPercent(v) : financialNumber(v))}
            contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))" }}
          />
          {series.map((s) => (
            <Line
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={1.85}
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ScenarioWorkbench({ symbol, currency }: { symbol: string; currency: string }) {
  const { history } = useStockFinancials(symbol, { periodType: "annual", limit: 10, publisherObservations: true });
  const { valuation } = useValuation(symbol);
  const s = valueSignal(valuation);
  const sorted = useMemo(() => [...history].sort((a, b) => a.fiscalYear - b.fiscalYear), [history]);
  const latest = sorted.at(-1);
  const base = finiteFinancial(latest?.revenue);
  const latestMargin =
    base && latest?.netIncome != null ? Math.round((Number(latest.netIncome) / base) * 100) : 10;
  const historicalPace = useMemo(() => {
    const g = growthResearch(sorted, "revenue");
    return g.cagr != null && Number.isFinite(g.cagr) ? Math.max(-25, Math.min(35, Math.round(g.cagr))) : 6;
  }, [sorted]);

  const [years, setYears] = useState(3);
  const [bear, setBear] = useState(-5);
  const [central, setCentral] = useState(5);
  const [bull, setBull] = useState(15);
  const [margin, setMargin] = useState(Math.max(-50, Math.min(60, latestMargin)));
  const [exitPe, setExitPe] = useState(10);
  const [target, setTarget] = useState(50);

  const scenarios = [
    { name: "Downside", g: bear },
    { name: "Base", g: central },
    { name: "Upside", g: bull },
  ];
  const paths = scenarios.map((sc) => financialScenario(base, sc.g, years, margin));
  const chart = paths[0].map((p, i) => ({
    year: `Year ${p.year}`,
    downside: p.revenue,
    base: paths[1][i].revenue,
    upside: paths[2][i].revenue,
  }));

  const shares = finiteFinancial(latest?.sharesOutstanding);
  const growthSteps = [bear, Math.round((bear + central) / 2), central, Math.round((central + bull) / 2), bull];
  const marginSteps = [Math.max(-50, margin - 6), Math.max(-50, margin - 3), margin, Math.min(80, margin + 3)];

  return (
    <div className="space-y-4 py-3" aria-label="Premium scenario workbench">
      <div className="flex items-center gap-2">
        <h3 className="text-lg font-semibold">Growth × margin scenario lab</h3>
        <ToolHelp tool="Growth × margin scenario lab" />
      </div>
      <p className="text-xs text-muted-foreground">
        Anchor: {latest?.fiscalYear ?? "—"} reported revenue <RollingNumber value={financialNumber(base, currency)} /> · latest observed margin {latestMargin}%.
      </p>

      {/* One-tap Scenario Presets */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { label: "Conservative", b: -8, c: 2, u: 8 },
          { label: `Historical pace (${historicalPace}%)`, b: Math.max(-25, historicalPace - 6), c: historicalPace, u: Math.min(40, historicalPace + 6) },
          { label: "Expansion", b: 2, c: 12, u: 22 },
        ].map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => {
              setBear(preset.b);
              setCentral(preset.c);
              setBull(preset.u);
            }}
            className="rounded-full border border-border bg-muted/40 px-3 py-1 text-[0.6875rem] font-semibold hover:border-primary hover:text-primary transition-colors"
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-border/70 p-3">
        <ResearchNumber label="Horizon (years)" value={years} onChange={(v) => setYears(Math.round(v))} min={1} max={10} />
        <ResearchNumber label="Assumed net margin %" value={margin} onChange={setMargin} min={-100} max={100} />
        <ResearchNumber label="Downside growth %/yr" value={bear} onChange={setBear} min={-50} max={50} />
        <ResearchNumber label="Base growth %/yr" value={central} onChange={setCentral} min={-50} max={50} />
        <ResearchNumber label="Upside growth %/yr" value={bull} onChange={setBull} min={-50} max={50} />
        <ResearchNumber label="Assumed exit P/E (×)" value={exitPe} onChange={setExitPe} min={1} max={60} />
      </div>

      {chart.length ? (
        <>
          <ResearchChart
            data={chart}
            x="year"
            label="Premium revenue scenario paths"
            series={[
              { key: "downside", label: "Downside", color: "#e34c68" },
              { key: "base", label: "Base", color: "#7865e9" },
              { key: "upside", label: "Upside", color: "#16a373" },
            ]}
          />
          <ResearchTable
            headers={
              shares && shares > 0
                ? ["Scenario", "Growth/yr", "End revenue", "End earnings", `Implied price (${exitPe}×)`]
                : ["Scenario", "Growth/yr", "End revenue", "End earnings"]
            }
            rows={scenarios.map((sc, i) => {
              const endRev = paths[i].at(-1)?.revenue ?? null;
              const endEarn = paths[i].at(-1)?.earnings ?? null;
              const impliedSharePrice =
                shares && shares > 0 && endEarn != null && endEarn > 0 ? (endEarn * exitPe) / shares : null;
              const irrPct =
                impliedSharePrice && s.price && s.price > 0
                  ? (Math.pow(impliedSharePrice / s.price, 1 / years) - 1) * 100
                  : null;
              return shares && shares > 0
                ? [
                    sc.name,
                    financialPercent(sc.g),
                    financialNumber(endRev, currency),
                    financialNumber(endEarn, currency),
                    impliedSharePrice != null
                      ? `${financialNumber(impliedSharePrice, currency)}${irrPct != null ? ` (${irrPct >= 0 ? "+" : ""}${irrPct.toFixed(1)}%/yr)` : ""}`
                      : "—",
                  ]
                : [sc.name, financialPercent(sc.g), financialNumber(endRev, currency), financialNumber(endEarn, currency)];
            })}
          />

          {/* 2D Growth x Margin Earnings Sensitivity Matrix */}
          <div className="space-y-1.5">
            <h4 className="font-semibold text-sm">Year-{years} earnings sensitivity matrix (Growth × Margin)</h4>
            <ResearchTable
              headers={["Growth \\ Margin", ...marginSteps.map((m) => `${m}%`)]}
              rows={growthSteps.map((g) => {
                const endRev = base ? base * Math.pow(1 + g / 100, years) : 0;
                return [
                  `${g >= 0 ? "+" : ""}${g}%/yr`,
                  ...marginSteps.map((m) => financialNumber((endRev * m) / 100, currency)),
                ];
              })}
            />
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">No positive annual revenue anchor is available. No scenario is invented.</p>
      )}

      <div className="rounded-xl border border-border/70 p-3 space-y-2">
        <h4 className="font-semibold text-sm">Reverse growth requirement</h4>
        <ResearchNumber label="Target total revenue change %" value={target} onChange={setTarget} min={-99} max={500} />
        <p className="text-xs">
          Reaching {target >= 0 ? "+" : ""}{target}% in <RollingNumber value={years} /> years requires{" "}
          <strong className="text-primary">
            <RollingNumber value={financialPercent(((1 + target / 100) ** (1 / years) - 1) * 100)} />
          </strong>{" "}
          compounded annual growth.
        </p>
      </div>

      <p className="text-xs text-muted-foreground">
        Illustrative assumptions only — flat margins and exit multiples ignore dilution, taxes, capex, and macro shifts.
      </p>
    </div>
  );
}

export function GrowthWorkbench({ symbol, currency }: { symbol: string; currency: string }) {
  const { history, isLoading } = useStockFinancials(symbol, { periodType: "annual", limit: 10, publisherObservations: true });
  const [metric, setMetric] = useState<"revenue" | "netIncome" | "eps">("revenue");
  const [span, setSpan] = useState(5);
  const latestYear = history.length ? Math.max(...history.map((r) => r.fiscalYear)) : new Date().getUTCFullYear();
  const windowRows = history.filter((r) => r.fiscalYear > latestYear - span);
  const result = growthResearch(windowRows, metric);
  const revResult = growthResearch(windowRows, "revenue");
  const niResult = growthResearch(windowRows, "netIncome");

  const validYoy = result.points.filter((p) => p.yoy != null).map((p) => p.yoy!);
  const positiveYoyCount = validYoy.filter((v) => v > 0).length;
  const avgCashConv = (() => {
    const vals = result.points.filter((p) => p.cashConversion != null).map((p) => p.cashConversion!);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  })();
  const opLeverage =
    revResult.cagr != null && niResult.cagr != null ? niResult.cagr - revResult.cagr : null;

  return (
    <div className="space-y-4 py-3" aria-label="Premium growth workbench">
      <div className="flex items-center gap-2">
        <h3 className="text-lg font-semibold">Growth quality &amp; operating leverage</h3>
        <ToolHelp tool="Growth quality" />
      </div>

      <div className="flex flex-wrap gap-3 text-xs">
        <label className="flex items-center gap-1.5">
          <span>Metric</span>
          <select
            aria-label="Growth research metric"
            className="border border-border rounded-md bg-background px-2 py-1.5"
            value={metric}
            onChange={(e) => setMetric(e.target.value as typeof metric)}
          >
            <option value="revenue">Revenue</option>
            <option value="netIncome">Net income</option>
            <option value="eps">EPS</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span>Window</span>
          <select
            aria-label="Growth research coverage"
            className="border border-border rounded-md bg-background px-2 py-1.5"
            value={span}
            onChange={(e) => setSpan(Number(e.target.value))}
          >
            {[3, 5, 10].map((v) => (
              <option key={v} value={v}>{v} fiscal years</option>
            ))}
          </select>
        </label>
      </div>

      {/* Growth Consistency KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
        <div className="rounded-lg bg-muted/35 p-2.5">
          <span className="block text-muted-foreground">Endpoint CAGR</span>
          <strong className={`text-sm ${(result.cagr ?? 0) >= 0 ? "text-bull" : "text-bear"}`}>
            <RollingNumber value={financialPercent(result.cagr)} />
          </strong>
        </div>
        <div className="rounded-lg bg-muted/35 p-2.5">
          <span className="block text-muted-foreground">Growth consistency</span>
          <strong className="text-sm">
            {validYoy.length ? `${positiveYoyCount}/${validYoy.length} yrs +` : "—"}
          </strong>
        </div>
        <div className="rounded-lg bg-muted/35 p-2.5">
          <span className="block text-muted-foreground">Operating leverage</span>
          <strong className={`text-sm ${opLeverage == null ? "text-muted-foreground" : opLeverage >= 0 ? "text-bull" : "text-bear"}`}>
            {opLeverage == null ? "—" : `${opLeverage >= 0 ? "+" : ""}${opLeverage.toFixed(1)}pp`}
          </strong>
        </div>
        <div className="rounded-lg bg-muted/35 p-2.5">
          <span className="block text-muted-foreground">Avg cash / profit</span>
          <strong className="text-sm">{avgCashConv == null ? "—" : `${avgCashConv.toFixed(2)}×`}</strong>
        </div>
      </div>

      {isLoading ? (
        <p role="status" className="text-sm text-muted-foreground">Loading filings…</p>
      ) : result.mixedCurrency ? (
        <p role="alert" className="text-sm text-destructive">Mixed reported currencies: growth comparisons withheld.</p>
      ) : (
        <>
          <ResearchChart
            data={result.points}
            x="year"
            label="Premium growth quality history"
            series={[{ key: "value", label: metric, color: "#7865e9" }]}
          />
          <ResearchTable
            headers={["Year", metric, "YoY", "Net margin", "Cash / profit"]}
            rows={result.points.map((r) => [
              r.year,
              metric === "eps" ? (r.value == null ? "—" : Number(r.value).toFixed(2)) : financialNumber(r.value, currency),
              financialPercent(r.yoy),
              financialPercent(r.margin),
              r.cashConversion == null ? "—" : `${r.cashConversion.toFixed(2)}×`,
            ])}
          />
        </>
      )}

      <p className="text-xs text-muted-foreground">
        Operating leverage equals Net Income CAGR minus Revenue CAGR (positive indicates expanding margins). Historical growth and cash conversion are diagnostic, not forward consensus.
      </p>
    </div>
  );
}

export function RiskWorkbench({ symbol, mode = "history" }: { symbol: string; mode?: "history" | "snowflake" }) {
  const [nowMs] = useState(() => Date.now());
  const [days, setDays] = useState(365);
  const [shock, setShock] = useState(-20);
  const [position, setPosition] = useState(10000);
  const from = new Date(nowMs - days * 86400000).toISOString().slice(0, 10);
  const { data: candles = [], isLoading, isError } = useQuery({
    queryKey: ["continua", "candles", symbol, "premium-risk", days],
    queryFn: () => historicalApi.getCandles(symbol, { interval: "1d", from }),
    staleTime: 15 * 60_000,
    retry: 1,
  });
  const filteredCandles = useMemo(() => candles.filter((c) => c.timestamp.slice(0, 10) >= from), [candles, from]);
  const risk = useMemo(() => priceRiskResearch(filteredCandles), [filteredCandles]);
  const { research, publisherRatios } = useResearch(symbol);
  const { valuation } = useValuation(symbol);
  const s = valueSignal(valuation);
  const r = publisherRatios ?? research?.ratios;

  // Compute observed window support/resistance range + return distribution histogram
  const rangeStats = useMemo(() => {
    const ordered = [...filteredCandles].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    const closes = ordered.map((c) => c.close).filter((v) => Number.isFinite(v) && v > 0);
    if (!closes.length) return null;
    const low = Math.min(...closes);
    const high = Math.max(...closes);
    const latest = closes[closes.length - 1];
    const pctInRange = high > low ? ((latest - low) / (high - low)) * 100 : 50;
    const bestReturn = risk.returns.length ? Math.max(...risk.returns) * 100 : null;
    const winRate = risk.lossFrequency != null ? 100 - risk.lossFrequency : null;
    const bins = [
      { label: "≤-3%", count: 0, neg: true },
      { label: "-3/-1%", count: 0, neg: true },
      { label: "-1/0%", count: 0, neg: true },
      { label: "0/+1%", count: 0, neg: false },
      { label: "+1/+3%", count: 0, neg: false },
      { label: "≥+3%", count: 0, neg: false },
    ];
    for (const ret of risk.returns) {
      const pct = ret * 100;
      if (pct <= -3) bins[0].count++;
      else if (pct <= -1) bins[1].count++;
      else if (pct < 0) bins[2].count++;
      else if (pct <= 1) bins[3].count++;
      else if (pct <= 3) bins[4].count++;
      else bins[5].count++;
    }
    return { low, high, latest, pctInRange, bestReturn, winRate, bins };
  }, [filteredCandles, risk.returns, risk.lossFrequency]);

  return (
    <div className="space-y-4 py-3" aria-label={mode === "snowflake" ? "Premium risk snowflake workbench" : "Premium volatility workbench"}>
      <div className="flex items-center gap-2">
        <h3 className="text-lg font-semibold">
          {mode === "snowflake" ? "Risk evidence & stress audit" : "Volatility, drawdown & recovery"}
        </h3>
        <ToolHelp tool="Volatility and drawdown" />
      </div>

      <label className="flex items-center gap-2 text-xs">
        <span>Observed window</span>
        <select
          aria-label="Risk research window"
          className="border border-border rounded-md bg-background px-2.5 py-1.5"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {[180, 365, 730].map((v) => (
            <option key={v} value={v}>{v} calendar days</option>
          ))}
        </select>
      </label>

      {isLoading ? (
        <p role="status" className="text-sm text-muted-foreground">Loading historical prices…</p>
      ) : isError ? (
        <p role="alert" className="text-sm text-destructive">Price history unavailable. No risk metrics are invented.</p>
      ) : (
        <>
          {/* Risk KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
            <div className="rounded-lg bg-muted/35 p-2.5">
              <span className="block text-muted-foreground">Annualized vol.</span>
              <strong className="text-sm"><RollingNumber value={financialPercent(risk.volatility)} /></strong>
            </div>
            <div className="rounded-lg bg-muted/35 p-2.5">
              <span className="block text-muted-foreground">Max drawdown</span>
              <strong className="text-sm text-bear"><RollingNumber value={financialPercent(risk.worst)} /></strong>
            </div>
            <div className="rounded-lg bg-muted/35 p-2.5">
              <span className="block text-muted-foreground">Positive sessions</span>
              <strong className="text-sm text-bull">
                {rangeStats?.winRate != null ? `${rangeStats.winRate.toFixed(1)}%` : "—"}
              </strong>
            </div>
            <div className="rounded-lg bg-muted/35 p-2.5">
              <span className="block text-muted-foreground">Best / Worst day</span>
              <strong className="text-xs">
                {rangeStats?.bestReturn != null ? `+${rangeStats.bestReturn.toFixed(1)}%` : "—"} /{" "}
                {risk.worstReturn != null ? `${risk.worstReturn.toFixed(1)}%` : "—"}
              </strong>
            </div>
          </div>

          {/* Observed Window Price Range Bar */}
          {rangeStats && (
            <div className="rounded-xl border border-border/70 p-3 space-y-2 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Observed {days}D trading range</span>
                <span className="text-primary font-semibold">{rangeStats.pctInRange.toFixed(0)}% of range</span>
              </div>
              <div className="relative h-2.5 rounded-full bg-muted">
                <div
                  className="absolute top-0 bottom-0 left-0 rounded-full bg-primary/35"
                  style={{ width: `${Math.max(4, Math.min(100, rangeStats.pctInRange))}%` }}
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3.5 w-3.5 rounded-full bg-primary border-2 border-background shadow"
                  style={{ left: `${Math.max(2, Math.min(98, rangeStats.pctInRange))}%` }}
                />
              </div>
              <div className="flex justify-between text-[0.6875rem] text-muted-foreground">
                <span>Support Low: {rangeStats.low.toFixed(2)}</span>
                <span>Current: {rangeStats.latest.toFixed(2)}</span>
                <span>Resistance High: {rangeStats.high.toFixed(2)}</span>
              </div>
            </div>
          )}

          <ResearchTable
            headers={["Historical measure", "Observed value"]}
            rows={[
              ["Annualized volatility", financialPercent(risk.volatility)],
              ["Maximum drawdown", financialPercent(risk.worst)],
              ["Current drawdown", financialPercent(risk.current)],
              ["Negative-return observations", financialPercent(risk.lossFrequency)],
              ["Worst observed close return", financialPercent(risk.worstReturn)],
              ["Worst episode peak", risk.worstPeak || "—"],
              ["Worst episode trough", risk.trough || "—"],
              ["Recovery to that peak", risk.recovery ?? (risk.trough ? "Not recovered within window" : "—")],
            ]}
          />

          <ResearchChart
            data={risk.points}
            x="date"
            label="Premium drawdown history"
            percent
            series={[{ key: "drawdown", label: "Drawdown from observed peak", color: "#e34c68" }]}
          />
          <ResearchChart
            data={risk.points}
            x="date"
            label="Premium rolling volatility"
            percent
            series={[{ key: "volatility20", label: "20-observation annualized volatility", color: "#7865e9" }]}
          />

          {/* Daily Return Distribution Histogram */}
          {rangeStats && risk.returns.length > 5 && (
            <div className="space-y-1.5">
              <h4 className="font-semibold text-sm">Daily return distribution ({risk.returns.length} sessions)</h4>
              <div className="h-44 min-w-0" role="img" aria-label="Daily return distribution histogram">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rangeStats.bins}>
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 4" />
                    <XAxis dataKey="label" tick={{ fontSize: "0.625rem" }} axisLine={false} tickLine={false} />
                    <YAxis width={32} tick={{ fontSize: "0.625rem" }} allowDecimals={false} />
                    <Tooltip
                      formatter={(v: number) => `${v} sessions`}
                      contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))" }}
                    />
                    <Bar dataKey="count" name="Sessions" barSize={14} radius={[3, 3, 0, 0]} isAnimationActive={false}>
                      {rangeStats.bins.map((b) => (
                        <Cell key={b.label} fill={b.neg ? "#e34c68" : "#16a373"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            <RollingNumber value={risk.points.length} /> distinct valid closes · <RollingNumber value={risk.returns.length} /> eligible returns · <RollingNumber value={risk.gaps} /> gaps over 7 days excluded.
          </p>
        </>
      )}

      {mode === "snowflake" && (
        <>
          <h4 className="font-semibold text-sm">Signal evidence, not an investment-grade rating</h4>
          <ResearchTable
            headers={["Factor", "Observed input", "Interpretation limit"]}
            rows={[
              ["Valuation", financialPercent(s.upside), `${s.agreement} model agreement, not business certainty`],
              ["Leverage", r?.debtToEquity == null ? "—" : `${(r.debtToEquity * 100).toFixed(2)}%`, "Reported ratio; sector context required"],
              ["Liquidity", r?.currentRatio == null ? "—" : `${r.currentRatio.toFixed(2)}×`, "Not bank regulatory liquidity"],
              ["Momentum", financialPercent(r?.priceMomentum3m), "Past price movement, not projected growth"],
              ["Drawdown", financialPercent(risk.worst), "Observed window only"],
            ]}
          />
        </>
      )}

      {/* Multi-Scenario Position Stress Tester */}
      <div className="rounded-xl border border-border/70 p-3 space-y-3">
        <h4 className="font-semibold text-sm">Position stress test</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <ResearchNumber label="Position value" value={position} onChange={setPosition} min={0} max={1e10} />
          <ResearchNumber label="Custom shock %" value={shock} onChange={setShock} min={-100} max={100} />
        </div>
        <p className="text-xs">
          After {shock >= 0 ? "+" : ""}{shock}% shock:{" "}
          <strong><RollingNumber value={financialNumber(position * (1 + shock / 100))} /></strong> (
          <span className={shock >= 0 ? "text-bull" : "text-bear"}>
            <RollingNumber value={financialNumber(position * (shock / 100))} />
          </span>)
        </p>
        <ResearchTable
          headers={["Shock scenario", "Post-shock value", "P&L impact"]}
          rows={[-30, -20, -10, 10, 20, 30].map((pct) => [
            `${pct > 0 ? "+" : ""}${pct}%`,
            financialNumber(position * (1 + pct / 100)),
            `${pct > 0 ? "+" : ""}${financialNumber(position * (pct / 100))}`,
          ])}
        />
      </div>
    </div>
  );
}

export function ScorecardWorkbench({ symbol }: { symbol: string }) {
  const { research, publisherRatios } = useResearch(symbol);
  const { valuation } = useValuation(symbol);
  const { history: financials } = useStockFinancials(symbol, { periodType: "annual", limit: 6, publisherObservations: true });
  const { history } = useDividendHistory(symbol);
  const { averages: benchmark } = useMarketBenchmark();
  const [roeFloor, setRoeFloor] = useState(15);
  const [debtCeiling, setDebtCeiling] = useState(100);
  const [liquidityFloor, setLiquidityFloor] = useState(1);

  const r = publisherRatios ?? research?.ratios;
  const s = valueSignal(valuation);
  const latestFin = [...financials].sort((a, b) => a.fiscalYear - b.fiscalYear).at(-1);
  const ocfToNi =
    latestFin?.operatingCashFlow != null && latestFin?.netIncome != null && Number(latestFin.netIncome) > 0
      ? Number(latestFin.operatingCashFlow) / Number(latestFin.netIncome)
      : null;
  const fcfVal = finiteFinancial(latestFin?.freeCashFlow);

  const checks = [
    { pillar: "Value", name: "Model-implied upside > 0", value: s.upside, threshold: 0, above: true, unit: "%" },
    { pillar: "Value", name: "P/E below market sample", value: r?.pe, threshold: benchmark.pe, above: false, unit: "×" },
    { pillar: "Value", name: "Dividend yield above market sample", value: r?.dividendYield == null ? null : r.dividendYield * 100, threshold: benchmark.dividendYield == null ? null : benchmark.dividendYield * 100, above: true, unit: "%" },
    { pillar: "Past", name: "ROE above your threshold", value: r?.roe == null ? null : r.roe * 100, threshold: roeFloor, above: true, unit: "%" },
    { pillar: "Past", name: "Positive reported net margin", value: r?.netMargin == null ? null : r.netMargin * 100, threshold: 0, above: true, unit: "%" },
    { pillar: "Quality", name: "Operating cash ≥ 80% of profit", value: ocfToNi == null ? null : ocfToNi * 100, threshold: 80, above: true, unit: "%" },
    { pillar: "Quality", name: "Positive free cash flow", value: fcfVal, threshold: 0, above: true, unit: "" },
    { pillar: "Health", name: "Debt/equity below your ceiling", value: r?.debtToEquity == null ? null : r.debtToEquity * 100, threshold: debtCeiling, above: false, unit: "%" },
    { pillar: "Health", name: "Current ratio above your floor", value: r?.currentRatio, threshold: liquidityFloor, above: true, unit: "×" },
    { pillar: "Dividend", name: "Nonnegative payout below 75%", value: r?.payoutRatio == null || r.payoutRatio < 0 ? null : r.payoutRatio * 100, threshold: 75, above: false, unit: "%" },
  ].map((c) => {
    const known = finiteFinancial(c.value) != null && finiteFinancial(c.threshold) != null;
    return {
      ...c,
      status: !known ? "Unknown" : (c.above ? c.value! > c.threshold! : c.value! < c.threshold!) ? "Pass" : "Fail",
    };
  });

  const pillars = ["Value", "Past", "Quality", "Health", "Dividend"].map((name) => {
    const list = checks.filter((c) => c.pillar === name);
    const passed = list.filter((c) => c.status === "Pass").length;
    const known = list.filter((c) => c.status !== "Unknown").length;
    return { name, passed, known, total: list.length, pct: known ? (passed / known) * 100 : 0 };
  });

  return (
    <div className="space-y-4 py-3" aria-label="Premium scorecard workbench">
      <div className="flex items-center gap-2">
        <h3 className="text-lg font-semibold">Snowflake evidence &amp; custom screens</h3>
        <ToolHelp tool="Risk snowflake" />
      </div>

      {/* 5-Pillar Visual Breakdown */}
      <div className="grid grid-cols-5 gap-2 text-center">
        {pillars.map((p) => (
          <div key={p.name} className="rounded-xl bg-muted/35 p-2 space-y-1.5">
            <p className="text-[0.625rem] font-semibold text-muted-foreground">{p.name}</p>
            <p className="text-xs font-bold tabular-nums">
              {p.passed}/{p.known || p.total}
            </p>
            <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${p.pct}%` }} />
            </div>
          </div>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        <RollingNumber value={checks.filter((c) => c.status !== "Unknown").length} />/<RollingNumber value={checks.length} /> evaluable checks ·{" "}
        <strong className="text-foreground"><RollingNumber value={checks.filter((c) => c.status === "Pass").length} /> passes</strong>.
      </p>

      {/* One-Tap Screening Presets */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { label: "Quality Compounder", roe: 18, debt: 60, liq: 1.2 },
          { label: "Balanced NSE", roe: 15, debt: 100, liq: 1.0 },
          { label: "Conservative Balance Sheet", roe: 12, debt: 50, liq: 1.5 },
        ].map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => {
              setRoeFloor(preset.roe);
              setDebtCeiling(preset.debt);
              setLiquidityFloor(preset.liq);
            }}
            className="rounded-full border border-border bg-muted/40 px-3 py-1 text-[0.6875rem] font-semibold hover:border-primary hover:text-primary transition-colors"
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl border border-border/70 p-3">
        <ResearchNumber label="Min ROE %" value={roeFloor} onChange={setRoeFloor} min={-100} max={100} />
        <ResearchNumber label="Max debt/equity %" value={debtCeiling} onChange={setDebtCeiling} min={0} max={1000} />
        <ResearchNumber label="Min current ratio" value={liquidityFloor} onChange={setLiquidityFloor} min={0} max={10} />
      </div>

      <ResearchTable
        headers={["Pillar / check", "Reported input", "Threshold", "Result"]}
        rows={checks.map((c) => [
          `${c.pillar}: ${c.name}`,
          c.value == null ? "—" : c.unit ? `${c.value.toFixed(2)}${c.unit}` : financialNumber(c.value),
          c.threshold == null ? "—" : c.unit ? `${c.threshold.toFixed(2)}${c.unit}` : financialNumber(c.threshold),
          c.status,
        ])}
      />

      {/* Side-by-Side Company vs NSE Market Sample */}
      <div className="space-y-1.5">
        <h4 className="font-semibold text-sm">Company vs NSE market sample</h4>
        <ResearchTable
          headers={["Metric", symbol, "NSE sample avg"]}
          rows={[
            ["P/E Ratio", r?.pe != null ? `${r.pe.toFixed(2)}×` : "—", benchmark.pe != null ? `${benchmark.pe.toFixed(2)}×` : "—"],
            ["ROE", r?.roe != null ? `${(r.roe * 100).toFixed(2)}%` : "—", benchmark.roe != null ? `${(benchmark.roe * 100).toFixed(2)}%` : "—"],
            ["Debt / Equity", r?.debtToEquity != null ? `${(r.debtToEquity * 100).toFixed(1)}%` : "—", benchmark.debtToEquity != null ? `${(benchmark.debtToEquity * 100).toFixed(1)}%` : "—"],
            ["Dividend Yield", r?.dividendYield != null ? `${(r.dividendYield * 100).toFixed(2)}%` : "—", benchmark.dividendYield != null ? `${(benchmark.dividendYield * 100).toFixed(2)}%` : "—"],
            ["3M Momentum", financialPercent(r?.priceMomentum3m), financialPercent(benchmark.priceMomentum3m)],
          ]}
        />
      </div>

      <p className="text-xs text-muted-foreground">
        <RollingNumber value={history.length} /> dividend payment records. Model agreement: {s.agreement.toLowerCase()} · <RollingNumber value={s.models.length} /> usable model(s).
      </p>
    </div>
  );
}
