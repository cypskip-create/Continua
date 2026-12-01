import { RollingNumber } from "@/components/shared/RollingNumber";
import { ToolHelp } from "@/components/shared/ToolHelp";
import { PremiumDetail } from "@/components/engine/PremiumDetail";
import { EstimateAudit } from "./EstimateAudit";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { InlineChartContainer as ResponsiveContainer, InlineChartTooltip as Tooltip } from "@/components/charts/InlineChart";
import { historicalApi } from "@/api/historicalApi";
import { useStockFinancials } from "@/hooks/useStockFinancials";
import type { StockEarningsEvent } from "@/api/types";
import { financialNumber, financialPercent, financialPeriod } from "@/lib/financialPresentation";
import { financialTab } from "./FinancialStatementExplorer";
import { ResearchTable } from "./ForecastWorkbenches";

export function ForecastDetail({ symbol, currency, events }: { symbol: string; currency: string; events: StockEarningsEvent[] }) {
  const estimates = events.filter((e) => e.revenueEstimate != null || e.epsEstimate != null);
  return (
    <section className="border-t border-border py-4 space-y-3">
      <div className="flex items-center gap-2">
        <h3 className="text-lg font-semibold">Forecasts &amp; analyst coverage</h3>
        <ToolHelp tool="Forecast" />
      </div>
      <p className="text-sm">
        <RollingNumber value={estimates.length} /> releases with sourced revenue or EPS estimates.
      </p>
      <p className="text-xs text-muted-foreground">
        Basic estimates remain free. Premium adds surprise-rate audits, moving-average price context, and reporting coverage analysis.
      </p>
      <PremiumDetail title="Forecasts & analyst coverage" symbol={symbol} currency={currency}>
        <ForecastResearchWorkbench symbol={symbol} currency={currency} events={events} />
      </PremiumDetail>
    </section>
  );
}

function ForecastResearchWorkbench({ symbol, currency, events }: { symbol: string; currency: string; events: StockEarningsEvent[] }) {
  const [tab, setTab] = useState("Financial estimates");
  const [filter, setFilter] = useState("All");
  const { history } = useStockFinancials(symbol, { periodType: "annual", limit: 10, publisherObservations: true });
  const estimates = useMemo(
    () =>
      events
        .filter((e) => e.revenueEstimate != null || e.epsEstimate != null)
        .sort((a, b) => a.fiscalYear - b.fiscalYear || (a.fiscalQuarter ?? 0) - (b.fiscalQuarter ?? 0)),
    [events],
  );

  const { data: candles = [] } = useQuery({
    queryKey: ["continua", "candles", symbol, "forecast-detail"],
    queryFn: () =>
      historicalApi.getCandles(symbol, {
        from: new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10),
      }),
    enabled: tab === "Price targets",
    staleTime: 15 * 60_000,
    retry: 1,
  });

  // Compute real beat/miss surprise statistics from sourced actual vs estimate pairs
  const surpriseStats = useMemo(() => {
    const epsPairs = estimates.filter((e) => e.epsActual != null && e.epsEstimate != null && e.epsEstimate !== 0);
    const revPairs = estimates.filter((e) => e.revenueActual != null && e.revenueEstimate != null && e.revenueEstimate !== 0);
    const epsBeats = epsPairs.filter((e) => Number(e.epsActual) >= Number(e.epsEstimate)).length;
    const revBeats = revPairs.filter((e) => Number(e.revenueActual) >= Number(e.revenueEstimate)).length;
    const avgEpsSurprise = epsPairs.length
      ? epsPairs.reduce((s, e) => s + ((Number(e.epsActual) - Number(e.epsEstimate)) / Math.abs(Number(e.epsEstimate))) * 100, 0) / epsPairs.length
      : null;
    return {
      epsCount: epsPairs.length,
      epsBeatRate: epsPairs.length ? (epsBeats / epsPairs.length) * 100 : null,
      revCount: revPairs.length,
      revBeatRate: revPairs.length ? (revBeats / revPairs.length) * 100 : null,
      avgEpsSurprise,
    };
  }, [estimates]);

  // Compute SMA-20, SMA-50, and 52W High/Low from verified daily candles
  const priceContext = useMemo(() => {
    const ordered = [...candles].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    if (!ordered.length) return { series: [], high52: null as number | null, low52: null as number | null, latest: null as number | null };
    const closes = ordered.map((c) => c.close);
    const high52 = Math.max(...closes);
    const low52 = Math.min(...closes);
    const latest = closes[closes.length - 1];
    const series = ordered.map((c, idx) => {
      const sma20 = idx >= 19 ? closes.slice(idx - 19, idx + 1).reduce((s, v) => s + v, 0) / 20 : null;
      const sma50 = idx >= 49 ? closes.slice(idx - 49, idx + 1).reduce((s, v) => s + v, 0) / 50 : null;
      return { date: c.timestamp.slice(0, 10), close: c.close, sma20, sma50 };
    });
    return { series, high52, low52, latest };
  }, [candles]);

  const sortedHistory = useMemo(() => [...history].sort((a, b) => b.fiscalYear - a.fiscalYear), [history]);
  const latestFiling = sortedHistory[0];

  return (
    <div aria-label="Premium analyst coverage workbench" className="space-y-4">
      {/* Beat Rate & Surprise KPI Strip */}
      <div className="grid grid-cols-3 gap-2 text-xs tabular-nums pt-2">
        <div className="rounded-lg bg-muted/35 p-2.5">
          <span className="block text-muted-foreground">EPS beat rate</span>
          <strong className="text-sm">
            {surpriseStats.epsBeatRate == null ? "—" : `${surpriseStats.epsBeatRate.toFixed(0)}%`}
          </strong>
          <span className="block text-[0.625rem] text-muted-foreground">{surpriseStats.epsCount} paired</span>
        </div>
        <div className="rounded-lg bg-muted/35 p-2.5">
          <span className="block text-muted-foreground">Revenue beat rate</span>
          <strong className="text-sm">
            {surpriseStats.revBeatRate == null ? "—" : `${surpriseStats.revBeatRate.toFixed(0)}%`}
          </strong>
          <span className="block text-[0.625rem] text-muted-foreground">{surpriseStats.revCount} paired</span>
        </div>
        <div className="rounded-lg bg-muted/35 p-2.5">
          <span className="block text-muted-foreground">Avg EPS surprise</span>
          <strong className={`text-sm ${(surpriseStats.avgEpsSurprise ?? 0) >= 0 ? "text-bull" : "text-bear"}`}>
            {financialPercent(surpriseStats.avgEpsSurprise)}
          </strong>
          <span className="block text-[0.625rem] text-muted-foreground">Observed</span>
        </div>
      </div>

      <EstimateAudit events={events} currency={currency} />

      <div className="flex gap-1 overflow-x-auto py-2 border-b border-border" role="tablist" aria-label="Forecast detail category">
        {["Financial estimates", "Price targets", "Consensus ratings"].map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={financialTab(tab === t)} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>

      {tab === "Financial estimates" && (
        <>
          <h3 className="text-lg font-semibold py-1">Reported vs estimated financials</h3>
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-sm tabular-nums">
              <thead>
                <tr>
                  <th className="text-left p-2">Period</th>
                  <th className="text-right p-2">Rev actual</th>
                  <th className="text-right p-2">Rev est.</th>
                  <th className="text-right p-2">EPS actual</th>
                  <th className="text-right p-2">EPS est.</th>
                  <th className="text-right p-2">EPS Δ%</th>
                </tr>
              </thead>
              <tbody>
                {estimates.map((e) => {
                  const epsDiff =
                    e.epsActual != null && e.epsEstimate != null && e.epsEstimate !== 0
                      ? ((Number(e.epsActual) - Number(e.epsEstimate)) / Math.abs(Number(e.epsEstimate))) * 100
                      : null;
                  return (
                    <tr key={e.id} className="border-t border-border">
                      <th className="text-left font-normal p-2">{financialPeriod(e)}</th>
                      <td className="text-right p-2"><RollingNumber value={financialNumber(e.revenueActual)} /></td>
                      <td className="text-right p-2"><RollingNumber value={financialNumber(e.revenueEstimate)} /></td>
                      <td className="text-right p-2"><RollingNumber value={e.epsActual == null ? "—" : Number(e.epsActual).toFixed(2)} /></td>
                      <td className="text-right p-2"><RollingNumber value={e.epsEstimate == null ? "—" : Number(e.epsEstimate).toFixed(2)} /></td>
                      <td className={`text-right p-2 font-medium ${epsDiff == null ? "text-muted-foreground" : epsDiff >= 0 ? "text-bull" : "text-bear"}`}>
                        {financialPercent(epsDiff)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!estimates.length && (
            <p className="text-sm text-muted-foreground py-2">
              No sourced estimate records. A scenario calculation is not substituted for consensus.
            </p>
          )}
        </>
      )}

      {tab === "Price targets" && (
        <div className="space-y-3">
          <h3 className="text-lg font-semibold">52-week price trend &amp; moving averages</h3>
          {priceContext.latest != null && priceContext.high52 != null && priceContext.low52 != null && (
            <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div className="rounded-lg bg-muted/35 p-2.5">
                <span className="block text-muted-foreground">52W Low</span>
                <strong className="text-sm">{financialNumber(priceContext.low52, currency)}</strong>
              </div>
              <div className="rounded-lg bg-muted/35 p-2.5">
                <span className="block text-muted-foreground">Latest Close</span>
                <strong className="text-sm text-primary">{financialNumber(priceContext.latest, currency)}</strong>
              </div>
              <div className="rounded-lg bg-muted/35 p-2.5">
                <span className="block text-muted-foreground">52W High</span>
                <strong className="text-sm">{financialNumber(priceContext.high52, currency)}</strong>
              </div>
            </div>
          )}
          {priceContext.series.length > 1 && (
            <div className="h-56" role="img" aria-label="Historical prices with SMA 20 and SMA 50">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={priceContext.series}>
                  <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 4" />
                  <XAxis dataKey="date" minTickGap={55} tick={{ fontSize: "0.625rem" }} />
                  <YAxis domain={["auto", "auto"]} width={50} tick={{ fontSize: "0.625rem" }} />
                  <Tooltip
                    formatter={(v: number) => financialNumber(v, currency)}
                    contentStyle={{ background: "hsl(var(--popover))", color: "hsl(var(--popover-foreground))", border: "1px solid hsl(var(--border))" }}
                  />
                  <Line dataKey="close" name="Close" stroke="#4f7cf5" strokeWidth={1.75} dot={false} isAnimationActive={false} />
                  <Line dataKey="sma20" name="SMA 20" stroke="#f59e0b" strokeWidth={1.3} dot={false} connectNulls={false} isAnimationActive={false} />
                  <Line dataKey="sma50" name="SMA 50" stroke="#7c3aed" strokeWidth={1.3} strokeDasharray="4 3" dot={false} connectNulls={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            No verified 12-month analyst targets or analyst count are supplied. No min/average/max forecast cone is invented.
          </p>
        </div>
      )}

      {tab === "Consensus ratings" && (
        <div className="space-y-3">
          <h3 className="text-lg font-semibold">Coverage &amp; disclosure audit</h3>
          <div role="tablist" aria-label="Analyst rating filter" className="flex gap-1">
            {["All", "Buy", "Hold", "Sell"].map((f) => (
              <button key={f} role="tab" aria-selected={filter === f} className={financialTab(filter === f)} onClick={() => setFilter(f)}>
                {f}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            No verified {filter === "All" ? "analyst" : filter.toLowerCase()} consensus ratings are supplied for {symbol}. Continua never fabricates analyst targets or broker ratings.
          </p>
          <ResearchTable
            headers={["Coverage indicator", "Observed status"]}
            rows={[
              ["Annual filings on record", `${sortedHistory.length} fiscal years`],
              ["Latest fiscal year covered", latestFiling ? `FY${latestFiling.fiscalYear}` : "—"],
              ["Latest publication date", latestFiling?.reportedAt ? latestFiling.reportedAt.slice(0, 10) : "Unknown"],
              ["Earnings releases tracked", `${events.length} events (${estimates.length} with estimates)`],
              ["Primary reporting currency", latestFiling?.currency ?? currency],
            ]}
          />
        </div>
      )}

      <Link to={`/engine?symbol=${encodeURIComponent(symbol)}`} className="block border-t border-border py-3 text-primary text-sm font-semibold">
        Review sourced company evidence in Engine →
      </Link>
    </div>
  );
}
