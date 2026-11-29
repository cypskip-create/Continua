import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from "recharts";
import { ArrowDownRight, ArrowUpRight, Layers, Loader2 } from "lucide-react";
import { fetchChipDistribution, fetchCapitalFlow } from "@/api/moomooEngine";
import { RollingNumber } from "@/components/shared/RollingNumber";

const compactMoney = (val: number, currency: string) =>
  `${val >= 0 ? "" : "−"}${currency} ${Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(Math.abs(val))}`;

export function MoomooChipCapitalDesk({
  symbol,
  exchange = "NSE",
  currency = "KES",
}: {
  symbol: string;
  exchange?: string;
  currency?: string;
}) {
  const chipsQuery = useQuery({
    queryKey: ["continua", "moomoo-chips", exchange, symbol],
    queryFn: () => fetchChipDistribution(symbol, exchange),
    staleTime: 60_000,
    retry: 1,
  });

  const flowQuery = useQuery({
    queryKey: ["continua", "moomoo-capital-flow", exchange, symbol],
    queryFn: () => fetchCapitalFlow(symbol, exchange),
    staleTime: 60_000,
    retry: 1,
  });

  const chips = chipsQuery.data;
  const flow = flowQuery.data;
  const maxShare = Math.max(...(chips?.buckets?.map((b) => b.sharePercent) ?? [1]), 0.1);
  const orderedBuckets = chips?.buckets ? [...chips.buckets].reverse() : [];
  const dailyFlow = (flow?.daily ?? []).slice(-30).map((d) => ({
    date: String(d.timestamp).slice(5, 10),
    netFlow: d.netFlow,
    inflow: d.inflow,
    outflow: d.outflow,
  }));

  return (
    <div className="space-y-6">
      {/* CYQ Chip / Cost Distribution */}
      <section className="space-y-4 rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-5" aria-label="CYQ Chip Cost Distribution">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-[#FF771C]">
              Moomoo CYQ Cost Distribution
            </p>
            <h3 className="flex items-center gap-2 text-base font-bold tracking-tight">
              <Layers className="h-4 w-4 text-[#FF771C]" />
              Shareholder Cost &amp; Profit Ratio · {symbol}
            </h3>
          </div>
          {chips?.available && chips.currentPrice != null && (
            <span className="text-xs font-semibold tabular-nums text-muted-foreground">
              Last {currency} {chips.currentPrice.toFixed(2)}
            </span>
          )}
        </div>

        {chipsQuery.isLoading ? (
          <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-[#FF771C]" />
            Estimating historical CYQ chip distribution…
          </div>
        ) : !chips?.available ? (
          <p className="py-4 text-xs text-muted-foreground">
            Not enough daily OHLCV history with trading volume to build chip cost distribution for {symbol}.
          </p>
        ) : (
          <div className="grid gap-5 md:grid-cols-12">
            {/* Key metrics column */}
            <div className="space-y-3 md:col-span-5">
              <div className="rounded-xl border border-border/60 bg-background/80 p-3.5">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-muted-foreground">Profitable Chips</span>
                  <span className="text-lg font-bold text-bull tabular-nums">
                    {chips.profitRatio != null ? (
                      <RollingNumber value={`${chips.profitRatio.toFixed(1)}%`} />
                    ) : (
                      "—"
                    )}
                  </span>
                </div>
                <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-bear/30">
                  <div
                    className="h-full rounded-full bg-bull transition-all"
                    style={{ width: `${Math.max(0, Math.min(100, chips.profitRatio ?? 0))}%` }}
                  />
                </div>
                <div className="mt-1.5 flex justify-between text-[0.625rem] text-muted-foreground">
                  <span className="text-bull">In Profit</span>
                  <span className="text-bear">Trapped Overhead</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-border/60 bg-background/80 p-3">
                  <p className="text-[0.625rem] text-muted-foreground">Average Cost</p>
                  <p className="mt-0.5 text-sm font-bold tabular-nums">
                    {chips.averageCost != null ? `${currency} ${chips.averageCost.toFixed(2)}` : "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-border/60 bg-background/80 p-3">
                  <p className="text-[0.625rem] text-muted-foreground">Peak Cost (POC)</p>
                  <p className="mt-0.5 text-sm font-bold text-[#FF771C] tabular-nums">
                    {chips.peakCost != null ? `${currency} ${chips.peakCost.toFixed(2)}` : "—"}
                  </p>
                </div>
                {chips.band70 && (
                  <div className="rounded-xl border border-border/60 bg-background/80 p-3">
                    <p className="text-[0.625rem] text-muted-foreground">70% Cost Band</p>
                    <p className="mt-0.5 text-xs font-semibold tabular-nums">
                      {chips.band70.low.toFixed(2)} – {chips.band70.high.toFixed(2)}
                    </p>
                    {chips.band70.concentrationPercent != null && (
                      <p className="text-[0.625rem] text-muted-foreground">
                        Overlap {chips.band70.concentrationPercent.toFixed(1)}%
                      </p>
                    )}
                  </div>
                )}
                {chips.band90 && (
                  <div className="rounded-xl border border-border/60 bg-background/80 p-3">
                    <p className="text-[0.625rem] text-muted-foreground">90% Cost Band</p>
                    <p className="mt-0.5 text-xs font-semibold tabular-nums">
                      {chips.band90.low.toFixed(2)} – {chips.band90.high.toFixed(2)}
                    </p>
                    {chips.band90.concentrationPercent != null && (
                      <p className="text-[0.625rem] text-muted-foreground">
                        Overlap {chips.band90.concentrationPercent.toFixed(1)}%
                      </p>
                    )}
                  </div>
                )}
              </div>
              {chips.basis && <p className="text-[0.625rem] text-muted-foreground">{chips.basis}</p>}
            </div>

            {/* Horizontal CYQ histogram */}
            <div className="rounded-xl border border-border/60 bg-background/80 p-3.5 md:col-span-7">
              <div className="mb-2 flex items-center justify-between text-[0.625rem] text-muted-foreground">
                <span>Price Level ({currency})</span>
                <span>Estimated Share Concentration</span>
              </div>
              <div className="space-y-1">
                {orderedBuckets.map((bucket) => {
                  const pct = Math.max(2, (bucket.sharePercent / maxShare) * 100);
                  const isPeak =
                    chips.peakCost != null && Math.abs(bucket.priceMid - chips.peakCost) < 1e-4;
                  return (
                    <div
                      key={`${bucket.priceLow}-${bucket.priceHigh}`}
                      className="flex items-center gap-2 text-[0.625rem] tabular-nums"
                    >
                      <span className="w-14 shrink-0 text-right text-muted-foreground">
                        {bucket.priceMid.toFixed(2)}
                      </span>
                      <div className="h-3.5 flex-1 overflow-hidden rounded-sm bg-muted/40">
                        <div
                          className="h-full rounded-sm"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: isPeak
                              ? "#FF771C"
                              : bucket.inProfit
                                ? "rgba(0, 168, 112, 0.78)"
                                : "rgba(224, 45, 72, 0.72)",
                          }}
                        />
                      </div>
                      <span className="w-10 shrink-0 text-right text-muted-foreground">
                        {bucket.sharePercent.toFixed(1)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Capital Flow & Money Velocity */}
      <section className="space-y-4 rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-5" aria-label="Capital Flow Analytics">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-[#FF771C]">
              CLV &amp; Chaikin Money Flow
            </p>
            <h3 className="text-base font-bold tracking-tight">
              Capital Flow &amp; Inflow Balance · {symbol}
            </h3>
          </div>
          {flow?.available && (
            <div className="flex items-center gap-2 text-xs tabular-nums">
              {flow.cmf20 != null && (
                <span
                  className={`rounded-full px-2.5 py-0.5 font-semibold ${
                    flow.cmf20 >= 0 ? "bg-bull/10 text-bull" : "bg-bear/10 text-bear"
                  }`}
                >
                  CMF20 {flow.cmf20 >= 0 ? "+" : ""}
                  {flow.cmf20.toFixed(3)}
                </span>
              )}
              {flow.relativeVolume != null && (
                <span className="rounded-full bg-muted px-2.5 py-0.5 font-semibold text-foreground">
                  RVOL {flow.relativeVolume.toFixed(2)}×
                </span>
              )}
            </div>
          )}
        </div>

        {flowQuery.isLoading ? (
          <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-[#FF771C]" />
            Computing session capital inflows and outflows…
          </div>
        ) : !flow?.available ? (
          <p className="py-4 text-xs text-muted-foreground">
            Capital flow estimation requires recorded daily candles with volume for {symbol}.
          </p>
        ) : (
          <>
            {flow.summary && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {Object.entries(flow.summary).map(([windowKey, stats]) => {
                  const positive = stats.netFlow >= 0;
                  const inflowPct = stats.inflowPercent ?? 50;
                  const windowLabel =
                    windowKey === "latest"
                      ? "1D"
                      : windowKey === "d5"
                        ? "5D"
                        : windowKey === "d10"
                          ? "10D"
                          : windowKey === "d20"
                            ? "20D"
                            : windowKey.toUpperCase();
                  return (
                    <div
                      key={windowKey}
                      className="rounded-xl border border-border/60 bg-background/80 p-3.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[0.6875rem] font-semibold uppercase text-muted-foreground">
                          {windowLabel} Net Flow
                        </span>
                        {positive ? (
                          <ArrowUpRight className="h-4 w-4 text-bull" />
                        ) : (
                          <ArrowDownRight className="h-4 w-4 text-bear" />
                        )}
                      </div>
                      <p
                        className={`mt-1 text-base font-bold tabular-nums ${
                          positive ? "text-bull" : "text-bear"
                        }`}
                      >
                        {positive ? "+" : ""}
                        {compactMoney(stats.netFlow, currency)}
                      </p>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-bear/35">
                        <div
                          className="h-full bg-bull"
                          style={{ width: `${Math.max(0, Math.min(100, inflowPct))}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex justify-between text-[0.625rem] text-muted-foreground tabular-nums">
                        <span>In {inflowPct.toFixed(0)}%</span>
                        <span>Out {(100 - inflowPct).toFixed(0)}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {dailyFlow.length >= 2 && (
              <div className="rounded-xl border border-border/60 bg-background/80 p-3.5">
                <p className="mb-2 text-xs font-semibold text-muted-foreground">
                  Daily Net Capital Flow (Last {dailyFlow.length} Sessions)
                </p>
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dailyFlow} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 4" vertical={false} />
                      <XAxis
                        dataKey="date"
                        minTickGap={24}
                        tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        width={48}
                        tickFormatter={(v) =>
                          Intl.NumberFormat("en", { notation: "compact" }).format(Number(v))
                        }
                        tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <ReferenceLine y={0} stroke="hsl(var(--border))" />
                      <Tooltip
                        contentStyle={{
                          background: "hsl(var(--popover))",
                          border: "1px solid hsl(var(--border))",
                          borderRadius: "8px",
                          fontSize: "11px",
                        }}
                      />
                      <Bar dataKey="netFlow" isAnimationActive={false} radius={[3, 3, 0, 0]}>
                        {dailyFlow.map((entry, idx) => (
                          <Cell
                            key={`${entry.date}-${idx}`}
                            fill={entry.netFlow >= 0 ? "#00A870" : "#E02D48"}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
            {flow.basis && <p className="text-[0.625rem] text-muted-foreground">{flow.basis}</p>}
          </>
        )}
      </section>
    </div>
  );
}
