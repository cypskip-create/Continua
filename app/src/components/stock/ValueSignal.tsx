import { RollingNumber } from "@/components/shared/RollingNumber";
import { Star } from "lucide-react";
import { useMemo, useState } from "react";
import { ToolHelp } from "@/components/shared/ToolHelp";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { InlineChartContainer as ResponsiveContainer, InlineChartTooltip as Tooltip } from "@/components/charts/InlineChart";
import { useValuation } from "@/hooks/useValuation";
import { useStockFinancials } from "@/hooks/useStockFinancials";
import { financialNumber, financialPercent, finiteFinancial } from "@/lib/financialPresentation";
import { modelPricePath, valueSignal } from "@/lib/valueSignal";
import { PremiumDetail } from "@/components/engine/PremiumDetail";
import { ResearchNumber, ResearchTable } from "./ForecastWorkbenches";

export function ValueSignal({ symbol, currency, expanded = false }: { symbol: string; currency: string; expanded?: boolean }) {
  const { valuation, isLoading, isError } = useValuation(symbol);
  const s = valueSignal(valuation);
  return (
    <section className="border-t border-border py-5 space-y-3" aria-label="Basic Continua rating">
      <div className="flex items-center gap-2">
        <h3 className="text-lg font-semibold">Continua Value Signal</h3>
        <ToolHelp tool="Continua Value Signal" />
      </div>
      {!isLoading && (
        <div
          className="flex gap-1 text-amber-500"
          role="img"
          aria-label={s.stars == null ? "Unrated: insufficient valuation evidence" : `${s.stars} out of 5 stars`}
        >
          {Array.from({ length: 5 }, (_, index) => (
            <Star
              key={index}
              size={24}
              fill={s.stars != null && index < s.stars ? "currentColor" : "none"}
              className={s.stars == null ? "text-muted-foreground/40" : undefined}
            />
          ))}
        </div>
      )}
      {isLoading ? (
        <p role="status">Calculating rating…</p>
      ) : s.stars == null ? (
        <p className="text-sm text-muted-foreground">
          {isError ? "Rating feed could not be loaded." : `Unrated — ${s.unavailableReason ?? "insufficient evidence"}`}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <span className="block text-muted-foreground">Model fair value</span>
              <strong><RollingNumber value={financialNumber(s.fair, currency)} /></strong>
            </div>
            <div>
              <span className="block text-muted-foreground">Model-implied upside</span>
              <strong className={s.upside != null && s.upside >= 0 ? "text-bull" : "text-bear"}>
                <RollingNumber value={s.upside != null ? `${s.upside >= 0 ? "+" : ""}${s.upside.toFixed(2)}%` : "—"} />
              </strong>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            <RollingNumber value={s.models.length} /> usable model(s) · {s.agreement.toLowerCase()} agreement · provisional model signal
          </p>
        </>
      )}
      <p className="text-xs text-muted-foreground">
        The Engine uses median model fair value. Stars require at least two matching models, a dated quote within seven days and model spread no greater than 50%. Mixed agreement uses wider bands. This is not a Morningstar rating or a buy/sell recommendation.
      </p>
      {expanded ? (
        <RatingResearch symbol={symbol} currency={currency} />
      ) : (
        <PremiumDetail title="Continua Value Signal research" symbol={symbol} currency={currency}>
          <RatingResearch symbol={symbol} currency={currency} />
        </PremiumDetail>
      )}
    </section>
  );
}

export function BasicPriceForecast({ symbol, currency, expanded = false }: { symbol: string; currency: string; expanded?: boolean }) {
  const { valuation } = useValuation(symbol);
  const s = valueSignal(valuation);
  const [months, setMonths] = useState(12);
  const [convergence, setConvergence] = useState(100);
  const [model, setModel] = useState("median");
  const [stress, setStress] = useState(0);

  const selected = model === "median" ? s.fair : s.models.find((m) => m.model === model)?.fairValue ?? null;
  const target = selected == null ? null : selected * (1 + (expanded ? stress : 0) / 100);
  const basePoints = modelPricePath(s.price, target, expanded ? months : 12, expanded ? convergence : 100);

  // Expanded multi-path fan: Conservative (-25% stress), Base, and Optimistic (+25% stress)
  const fanPoints = useMemo(() => {
    if (!expanded || !basePoints.length || selected == null || s.price == null) return [];
    const lowPath = modelPricePath(s.price, target! * 0.75, months, convergence);
    const highPath = modelPricePath(s.price, target! * 1.25, months, convergence);
    return basePoints.map((pt, idx) => ({
      month: pt.month,
      conservative: lowPath[idx]?.value ?? null,
      base: pt.value,
      optimistic: highPath[idx]?.value ?? null,
    }));
  }, [expanded, basePoints, selected, s.price, target, months, convergence]);

  const endValue = basePoints.at(-1)?.value ?? null;
  const totalMovePct = endValue != null && s.price ? ((endValue / s.price) - 1) * 100 : null;
  const annualizedCagr =
    endValue != null && s.price && s.price > 0 && months > 0
      ? (Math.pow(endValue / s.price, 12 / months) - 1) * 100
      : null;
  const optEnd = fanPoints.at(-1)?.optimistic ?? null;
  const consEnd = fanPoints.at(-1)?.conservative ?? null;
  const upsideKes = optEnd != null && s.price != null ? Math.max(0, optEnd - s.price) : null;
  const downsideKes = consEnd != null && s.price != null ? Math.max(0.001, s.price - consEnd) : null;
  const payoffRatio =
    upsideKes != null && downsideKes != null && consEnd != null && s.price != null && consEnd < s.price
      ? upsideKes / downsideKes
      : null;

  return (
    <section className="border-t border-border py-5 space-y-3">
      <div className="flex items-center gap-2">
        <h3 className="text-lg font-semibold">{expanded ? "Price scenario sensitivity & fan" : "Basic price forecast"}</h3>
        <ToolHelp tool="Basic price forecast" />
      </div>
      <p className="text-xs text-muted-foreground">
        Illustrative model-price path, not an analyst target or predicted market price. The default assumes linear convergence to today&apos;s median model fair value over 12 months.
      </p>

      {expanded && (
        <div className="space-y-3 rounded-xl border border-border/70 p-3">
          <div className="flex flex-wrap gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              <span>Horizon</span>
              <select
                aria-label="Price scenario horizon"
                className="border border-border rounded-md bg-background px-2 py-1.5"
                value={months}
                onChange={(e) => setMonths(Number(e.target.value))}
              >
                {[6, 12, 24, 36].map((n) => (
                  <option key={n} value={n}>{n} months</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span>Convergence</span>
              <input
                aria-label="Price scenario convergence"
                className="border border-border rounded-md bg-background px-2 py-1.5 w-16"
                type="number"
                min={0}
                max={100}
                value={convergence}
                onChange={(e) => setConvergence(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
              />
              <span>%</span>
            </label>
            <label className="flex items-center gap-1.5">
              <span>Anchor</span>
              <select
                aria-label="Price research model"
                className="border border-border rounded-md bg-background px-2 py-1.5 max-w-full"
                value={model}
                onChange={(e) => setModel(e.target.value)}
              >
                <option value="median">Median usable models</option>
                {s.models.map((m) => (
                  <option key={m.model} value={m.model}>{m.model}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ResearchNumber label="Fair-value stress %" value={stress} onChange={setStress} min={-75} max={100} />
            <div className="flex gap-1.5 ml-auto">
              {[-25, 0, 25].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setStress(preset)}
                  className={`rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold border transition-colors ${
                    stress === preset ? "border-primary bg-primary/12 text-primary" : "border-border text-muted-foreground"
                  }`}
                >
                  {preset > 0 ? `+${preset}%` : `${preset}%`}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {basePoints.length ? (
        <>
          <div className={`grid gap-2 text-xs tabular-nums border-y border-border/60 py-2.5 ${expanded ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2"}`}>
            <div>
              <span className="block text-muted-foreground">Reference price</span>
              <strong className="text-sm"><RollingNumber value={financialNumber(s.price, currency)} /></strong>
            </div>
            <div>
              <span className="block text-muted-foreground">Base scenario ({expanded ? months : 12}m)</span>
              <strong className="text-sm"><RollingNumber value={financialNumber(endValue, currency)} /></strong>
            </div>
            {expanded && (
              <>
                <div>
                  <span className="block text-muted-foreground">Implied CAGR</span>
                  <strong className={`text-sm ${annualizedCagr != null && annualizedCagr >= 0 ? "text-bull" : "text-bear"}`}>
                    <RollingNumber value={financialPercent(annualizedCagr)} />
                  </strong>
                </div>
                <div>
                  <span className="block text-muted-foreground">Total move / Payoff</span>
                  <strong className="text-sm">
                    <RollingNumber value={financialPercent(totalMovePct)} />
                    {payoffRatio != null && <span className="text-muted-foreground font-normal"> · {payoffRatio.toFixed(1)}×</span>}
                  </strong>
                </div>
              </>
            )}
          </div>

          <div className="h-56 min-w-0" role="img" aria-label={expanded ? "Expanded price scenario fan chart" : "Basic model price forecast chart"}>
            <ResponsiveContainer width="100%" height="100%">
              {expanded && fanPoints.length ? (
                <LineChart data={fanPoints}>
                  <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 4" />
                  <XAxis dataKey="month" tick={{ fontSize: "0.625rem" }} />
                  <YAxis width={54} domain={["auto", "auto"]} tickFormatter={(v) => financialNumber(v)} tick={{ fontSize: "0.625rem" }} />
                  <Tooltip formatter={(v: number) => financialNumber(v, currency)} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))" }} />
                  <Line dataKey="optimistic" name="Optimistic (+25%)" stroke="#16a373" strokeDasharray="4 4" strokeWidth={1.75} dot={false} isAnimationActive={false} />
                  <Line dataKey="base" name="Base convergence" stroke="#7865e9" strokeWidth={2.25} dot={{ r: 2.5 }} isAnimationActive={false} />
                  <Line dataKey="conservative" name="Conservative (-25%)" stroke="#e34c68" strokeDasharray="4 4" strokeWidth={1.75} dot={false} isAnimationActive={false} />
                </LineChart>
              ) : (
                <LineChart data={basePoints}>
                  <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 4" />
                  <XAxis dataKey="month" tick={{ fontSize: "0.625rem" }} />
                  <YAxis width={52} domain={["auto", "auto"]} tickFormatter={(v) => financialNumber(v)} tick={{ fontSize: "0.625rem" }} />
                  <Tooltip formatter={(v: number) => financialNumber(v, currency)} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))" }} />
                  <Line dataKey="value" name="Illustrative price" stroke="#7865e9" strokeDasharray="5 4" dot={{ r: 3 }} isAnimationActive={false} />
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">No usable valuation inputs for a price scenario. No forecast is invented.</p>
      )}

      <p className="text-xs text-muted-foreground">
        Model values can change. No probability, expected return, dividend adjustment or guarantee of convergence is implied.
      </p>

      {expanded && (
        <>
          <h4 className="font-semibold pt-2">Convergence sensitivity matrix</h4>
          <ResearchTable
            headers={["Convergence", "Conservative", "Base price", "Optimistic", "Base Δ%"]}
            rows={[0, 25, 50, 75, 100].map((c) => {
              const baseEnd = modelPricePath(s.price, target, months, c).at(-1)?.value;
              const lowEnd = target != null ? modelPricePath(s.price, target * 0.75, months, c).at(-1)?.value : null;
              const highEnd = target != null ? modelPricePath(s.price, target * 1.25, months, c).at(-1)?.value : null;
              return [
                `${c}%`,
                financialNumber(lowEnd, currency),
                financialNumber(baseEnd, currency),
                financialNumber(highEnd, currency),
                baseEnd != null && s.price ? `${((baseEnd / s.price - 1) * 100).toFixed(2)}%` : "—",
              ];
            })}
          />
        </>
      )}

      {!expanded && (
        <PremiumDetail title="Price forecast research" symbol={symbol} currency={currency}>
          <BasicPriceForecast symbol={symbol} currency={currency} expanded />
        </PremiumDetail>
      )}
    </section>
  );
}

/** Mounted only after subscriber verification; basic stars remain outside this boundary. */
export function RatingResearch({ symbol, currency }: { symbol: string; currency: string }) {
  const { valuation } = useValuation(symbol);
  const { history } = useStockFinancials(symbol, { periodType: "annual", limit: 10, publisherObservations: true });
  const [mosDiscount, setMosDiscount] = useState(20);
  const s = valueSignal(valuation);

  const annual = [...history].sort((a, b) => a.fiscalYear - b.fiscalYear);
  const latest = annual.at(-1);
  const ni = finiteFinancial(latest?.netIncome);
  const rev = finiteFinancial(latest?.revenue);
  const cash = finiteFinancial(latest?.operatingCashFlow);
  const fcf = finiteFinancial(latest?.freeCashFlow);
  const equity = finiteFinancial(latest?.totalEquity);
  const assets = finiteFinancial(latest?.totalAssets);
  const debt = finiteFinancial(latest?.totalDebt);
  const coveredProfitYears = annual.filter((r) => finiteFinancial(r.netIncome) != null).length;
  const positiveYears = annual.filter((r) => (finiteFinancial(r.netIncome) ?? 0) > 0).length;

  // Fair-value vs market price visual gauge bounds
  const gaugeValues = [s.low, s.fair, s.high, s.price].filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
  const gaugeMin = gaugeValues.length ? Math.min(...gaugeValues) * 0.92 : 0;
  const gaugeMax = gaugeValues.length ? Math.max(...gaugeValues) * 1.08 : 1;
  const posPct = (v: number | null) =>
    v == null || gaugeMax <= gaugeMin ? 0 : Math.max(2, Math.min(98, ((v - gaugeMin) / (gaugeMax - gaugeMin)) * 100));

  const mosEntryPrice = s.fair != null ? s.fair * (1 - mosDiscount / 100) : null;
  const mosGapPct = mosEntryPrice != null && s.price ? ((mosEntryPrice / s.price) - 1) * 100 : null;

  const qualityChecks = [
    ["Profitability streak", coveredProfitYears ? `${positiveYears}/${coveredProfitYears} yrs (${Math.round((positiveYears / coveredProfitYears) * 100)}%)` : "—"],
    ["Net profit margin", rev && ni != null ? `${((ni / rev) * 100).toFixed(2)}%` : "—"],
    ["Operating cash / earnings", ni != null && ni > 0 && cash != null ? `${(cash / ni).toFixed(2)}×` : "—"],
    ["Free cash flow (latest)", fcf != null ? financialNumber(fcf, currency) : "—"],
    ["Return on equity (ROE)", equity && equity > 0 && ni != null ? `${((ni / equity) * 100).toFixed(2)}%` : "—"],
    ["Return on assets (ROA)", assets && assets > 0 && ni != null ? `${((ni / assets) * 100).toFixed(2)}%` : "—"],
    ["Debt / equity", equity && equity > 0 && debt != null ? `${(debt / equity).toFixed(2)}×` : "—"],
  ];

  const evidence = [
    ["Earnings resilience", `${positiveYears}/${coveredProfitYears} covered annual periods profitable. Missing periods are not passes.`],
    ["Cash conversion", ni != null && ni > 0 && cash != null ? `${(cash / ni).toFixed(2)}× operating cash / earnings in ${latest?.fiscalYear}. Review working capital and one-off items.` : "Insufficient positive earnings/cash-flow inputs."],
    ["Balance-sheet leverage", equity != null && equity > 0 && debt != null ? `${(debt / equity).toFixed(2)}× disclosed debt/equity. Sector context matters; financial firms differ from industrial companies.` : "Complete disclosed debt/equity inputs unavailable."],
    ["Business durability", "No independent economic-moat assessment is licensed or supplied. Ratios alone cannot establish competitive advantage."],
    ["Capital allocation", "Review distributions, reinvestment and borrowing together. No management-quality judgement is fabricated from a single ratio."],
  ];

  return (
    <section className="border-t border-border py-5 space-y-5" aria-label="Expanded rating research">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">Engine · Premium Valuation Research</p>
        <h3 className="text-lg font-semibold mt-0.5">Inside the Continua Value Signal</h3>
      </div>

      {/* Visual Fair Value Range Gauge */}
      {s.fair != null && s.price != null && (
        <div className="rounded-xl border border-border/70 p-3.5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Market price vs model fair-value range</span>
            <span className={`font-bold tabular-nums ${(s.upside ?? 0) >= 0 ? "text-bull" : "text-bear"}`}>
              {s.upside != null ? `${s.upside >= 0 ? "+" : ""}${s.upside.toFixed(1)}% implied` : "—"}
            </span>
          </div>
          <div className="relative h-3 rounded-full bg-muted/70">
            {s.low != null && s.high != null && (
              <div
                className="absolute top-0 bottom-0 rounded-full bg-primary/25"
                style={{ left: `${posPct(s.low)}%`, width: `${Math.max(4, posPct(s.high) - posPct(s.low))}%` }}
              />
            )}
            <div
              title="Median fair value"
              className="absolute top-1/2 -translate-y-1/2 h-4 w-1 rounded-full bg-primary"
              style={{ left: `${posPct(s.fair)}%` }}
            />
            <div
              title="Current market price"
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-4 w-4 rounded-full border-2 border-background bg-foreground shadow"
              style={{ left: `${posPct(s.price)}%` }}
            />
          </div>
          <div className="flex justify-between text-[0.6875rem] text-muted-foreground tabular-nums">
            <span>Low: {financialNumber(s.low, currency)}</span>
            <span className="text-primary font-semibold">Fair: {financialNumber(s.fair, currency)}</span>
            <span>High: {financialNumber(s.high, currency)}</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm tabular-nums">
        <div className="rounded-lg bg-muted/35 p-2.5">
          <p className="text-[0.6875rem] text-muted-foreground">Model range</p>
          <strong className="text-xs sm:text-sm"><RollingNumber value={financialNumber(s.low, currency)} />–<RollingNumber value={financialNumber(s.high, currency)} /></strong>
        </div>
        <div className="rounded-lg bg-muted/35 p-2.5">
          <p className="text-[0.6875rem] text-muted-foreground">Model spread / median</p>
          <strong className="text-xs sm:text-sm"><RollingNumber value={s.spread == null ? "Unavailable" : `${(s.spread * 100).toFixed(2)}%`} /></strong>
        </div>
        <div className="rounded-lg bg-muted/35 p-2.5 col-span-2 sm:col-span-1">
          <p className="text-[0.6875rem] text-muted-foreground">Model agreement</p>
          <strong className="text-xs sm:text-sm capitalize">{s.agreement.toLowerCase()} ({s.models.length} models)</strong>
        </div>
      </div>

      {/* Interactive Margin-of-Safety Calculator */}
      {s.fair != null && (
        <div className="rounded-xl border border-border/70 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">Margin-of-safety calculator</h4>
            <div className="flex gap-1">
              {[10, 20, 30, 40].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setMosDiscount(d)}
                  className={`rounded-full px-2.5 py-0.5 text-[0.6875rem] font-semibold border transition-colors ${
                    mosDiscount === d ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground"
                  }`}
                >
                  {d}%
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
            <div>
              <span className="block text-muted-foreground">Target price at {mosDiscount}% discount</span>
              <strong className="text-sm text-primary"><RollingNumber value={financialNumber(mosEntryPrice, currency)} /></strong>
            </div>
            <div>
              <span className="block text-muted-foreground">Distance from current price</span>
              <strong className={`text-sm ${mosGapPct != null && mosGapPct >= 0 ? "text-bull" : "text-muted-foreground"}`}>
                <RollingNumber value={financialPercent(mosGapPct)} />
              </strong>
            </div>
          </div>
        </div>
      )}

      {/* Model Breakdown Table */}
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap text-sm tabular-nums">
          <thead>
            <tr>
              <th className="text-left py-2">Usable model</th>
              <th className="text-right px-3">Fair value</th>
              <th className="text-right">Implied upside</th>
            </tr>
          </thead>
          <tbody>
            {s.models.map((m) => (
              <tr className="border-t border-border" key={m.model}>
                <th className="text-left py-2 font-normal">{m.model}</th>
                <td className="text-right px-3"><RollingNumber value={financialNumber(m.fairValue, currency)} /></td>
                <td className={`text-right font-medium ${s.price && m.fairValue! >= s.price ? "text-bull" : "text-bear"}`}>
                  <RollingNumber value={s.price ? `${((m.fairValue! / s.price - 1) * 100).toFixed(2)}%` : "—"} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Star-Band Price Thresholds Matrix */}
      {s.fair != null && (
        <div className="space-y-2">
          <h4 className="font-semibold text-sm">Star-band valuation thresholds</h4>
          <ResearchTable
            headers={["Signal band", "Implied upside rule", "Reference price threshold"]}
            rows={[
              ["5 Stars (Deep discount)", `≥ +${s.bands[1]}%`, `≤ ${financialNumber(s.fair / (1 + s.bands[1] / 100), currency)}`],
              ["4 Stars (Undervalued)", `≥ +${s.bands[0]}%`, `≤ ${financialNumber(s.fair / (1 + s.bands[0] / 100), currency)}`],
              ["3 Stars (Near fair value)", `±${s.bands[0]}%`, `${financialNumber(s.fair / (1 + s.bands[0] / 100), currency)} – ${financialNumber(s.fair / Math.max(0.1, 1 - s.bands[0] / 100), currency)}`],
              ["2 Stars (Overvalued)", `≤ −${s.bands[0]}%`, `≥ ${financialNumber(s.fair / Math.max(0.1, 1 - s.bands[0] / 100), currency)}`],
              ["1 Star (High premium)", `≤ −${s.bands[1]}%`, `≥ ${financialNumber(s.fair / Math.max(0.1, 1 - s.bands[1] / 100), currency)}`],
            ]}
          />
        </div>
      )}

      {/* Fundamental Quality & Durability Snapshot */}
      <div className="space-y-2">
        <h4 className="font-semibold text-sm">Fundamental quality & cash-flow audit</h4>
        <ResearchTable headers={["Metric", "Latest reported value"]} rows={qualityChecks} />
      </div>

      {s.models.map((m) => (
        <details key={m.model} className="border-b border-border pb-3">
          <summary className="font-semibold cursor-pointer text-sm">{m.model} · assumptions &amp; inputs</summary>
          <p className="mt-2 text-xs text-muted-foreground">{m.methodology}</p>
          <dl className="mt-2 text-xs">
            {Object.entries(m.inputs ?? {}).map(([key, v]) => (
              <div key={key} className="flex justify-between gap-3 py-1">
                <dt>{key}</dt>
                <dd><RollingNumber value={typeof v === "number" ? financialNumber(v) : v ?? "—"} /></dd>
              </div>
            ))}
          </dl>
        </details>
      ))}

      <h4 className="font-semibold text-sm">Evidence behind the research</h4>
      {evidence.map(([title, body]) => (
        <div key={title}>
          <h5 className="text-sm font-semibold">{title}</h5>
          <p className="text-xs text-muted-foreground mt-1">{body}</p>
        </div>
      ))}

      <p className="text-xs text-muted-foreground">
        <RollingNumber value={s.excluded} /> unusable or price-mismatched model(s) excluded. Latest covered filing: {latest?.reportedAt ? new Date(latest.reportedAt).toLocaleDateString() : "date unavailable"}. Quote: <RollingNumber value={s.priceAsOf ? new Date(s.priceAsOf).toLocaleString() : "date unavailable"} />. Engine calculation: <RollingNumber value={s.calculatedAt ? new Date(s.calculatedAt).toLocaleString() : "unavailable"} />. Continua research is not licensed Morningstar research.
      </p>
    </section>
  );
}
