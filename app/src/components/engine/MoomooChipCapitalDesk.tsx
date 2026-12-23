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
  mode = "all",
}: {
  symbol: string;
  exchange?: string;
  currency?: string;
  mode?: "all" | "chips" | "flow";
}) {
  const showChips = mode === "all" || mode === "chips";
  const showFlow = mode === "all" || mode === "flow";

  const chipsQuery = useQuery({
    queryKey: ["continua", "moomoo-chips", exchange, symbol],
    queryFn: () => fetchChipDistribution(symbol, exchange),
    enabled: showChips,
    staleTime: 60_000,
    retry: 1,
  });

  const flowQuery = useQuery({
    queryKey: ["continua", "moomoo-capital-flow", exchange, symbol],
    queryFn: () => fetchCapitalFlow(symbol, exchange),
    enabled: showFlow,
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
    <div className="divide-y divide-border/50">
      {/* Money / Capital Flow */}
      {showFlow && (
        <section className="space-y-4 py-4" aria-label="Money Flow Analytics">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-primary">
                Money Flow
              </p>
              <h3 className="text-sm font-bold tracking-tight">
                Capital Inflow &amp; Outflow · {symbol}
              </h3>
            </div>
            {flow?.available && (
              <div className="flex items-center gap-2 text-xs tabular-nums">
                {flow.cmf20 != null && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-semibold ${
                      flow.cmf20 >= 0 ? "bg-bull/12 text-bull" : "bg-bear/12 text-bear"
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
            <div className="flex items-center gap-2 py-5 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Computing session capital inflows and outflows…
            </div>
          ) : flowQuery.isError ? (
            <div className="flex items-center justify-between gap-2 py-2 text-xs text-muted-foreground">
              <span>Unable to load capital flow for {symbol} right now.</span>
              <button type="button" onClick={() => flowQuery.refetch()} className="text-primary font-semibold hover:underline">
                Retry
              </button>
            </div>
          ) : !flow?.available ? (
            <p className="py-2 text-xs text-muted-foreground">
              Money flow requires recorded daily trading volume for {symbol}.
            </p>
          ) : (
            <>
              {flow.summary && (
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-border/50 py-3 sm:grid-cols-4">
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
                      <div key={windowKey}>
                        <div className="flex items-center justify-between">
                          <span className="text-[0.625rem] font-semibold uppercase text-muted-foreground">
                            {windowLabel} Net
                          </span>
                          {positive ? (
                            <ArrowUpRight className="h-3.5 w-3.5 text-bull" />
                          ) : (
                            <ArrowDownRight className="h-3.5 w-3.5 text-bear" />
                          )}
                        </div>
                        <p
                          className={`mt-0.5 text-sm font-bold tabular-nums ${
                            positive ? "text-bull" : "text-bear"
                          }`}
                        >
                          {positive ? "+" : ""}
                          {compactMoney(stats.netFlow, currency)}
                        </p>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-bear/35">
                          <div
                            className="h-full bg-bull"
                            style={{ width: `${Math.max(0, Math.min(100, inflowPct))}%` }}
                          />
                        </div>
                        <div className="mt-1 flex justify-between text-[0.625rem] text-muted-foreground tabular-nums">
                          <span>In {inflowPct.toFixed(0)}%</span>
                          <span>Out {(100 - inflowPct).toFixed(0)}%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Moomoo 4-Tier Order-Size Capital Flow Breakdown */}
              {flow.orderTiers && flow.orderTiers.length > 0 && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-foreground">Order-Size Capital Breakdown (20D)</p>
                    <span className="text-[0.625rem] text-muted-foreground">Inflow vs Outflow by Size Tier</span>
                  </div>
                  <div className="space-y-2">
                    {flow.orderTiers.map((tier) => {
                      const tot = tier.inflow + tier.outflow;
                      const inPct = tot > 0 ? (tier.inflow / tot) * 100 : 50;
                      const pos = tier.netFlow >= 0;
                      return (
                        <div key={tier.tier} className="space-y-1">
                          <div className="flex items-center justify-between text-[0.6875rem] tabular-nums">
                            <span className="font-medium text-foreground">{tier.label}</span>
                            <span className={`font-semibold ${pos ? "text-bull" : "text-bear"}`}>
                              {pos ? "+" : ""}{compactMoney(tier.netFlow, currency)}
                            </span>
                          </div>
                          <div className="flex h-2 w-full overflow-hidden rounded-full bg-bear/35">
                            <div className="bg-bull transition-all" style={{ width: `${Math.max(2, Math.min(98, inPct))}%` }} />
                          </div>
                          <div className="flex justify-between text-[0.625rem] text-muted-foreground tabular-nums">
                            <span>In: {compactMoney(tier.inflow, currency)} ({inPct.toFixed(0)}%)</span>
                            <span>Out: {compactMoney(tier.outflow, currency)} ({(100 - inPct).toFixed(0)}%)</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {dailyFlow.length >= 2 && (
                <div>
                  <p className="mb-2 text-xs font-medium text-muted-foreground">
                    Daily Net Capital Flow (Last {dailyFlow.length} Sessions)
                  </p>
                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dailyFlow} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <XAxis
                          dataKey="date"
                          minTickGap={24}
                          tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          width={46}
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
                              fill={entry.netFlow >= 0 ? "#00A357" : "#E02D48"}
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
      )}

      {/* Cost Distribution (CYQ) */}
      {showChips && (
        <section className="space-y-4 py-4" aria-label="Cost Distribution">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-primary">
                Cost Distribution
              </p>
              <h3 className="flex items-center gap-2 text-sm font-bold tracking-tight">
                <Layers className="h-4 w-4 text-primary" />
                Holder Cost &amp; Profit Ratio · {symbol}
              </h3>
            </div>
            {chips?.available && chips.currentPrice != null && (
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums">
                {chips.supportPrice != null && (
                  <span className="rounded-full bg-bull/12 px-2 py-0.5 text-[0.6875rem] text-bull">
                    Support {currency} {chips.supportPrice.toFixed(2)}
                  </span>
                )}
                {chips.resistancePrice != null && (
                  <span className="rounded-full bg-bear/12 px-2 py-0.5 text-[0.6875rem] text-bear">
                    Resistance {currency} {chips.resistancePrice.toFixed(2)}
                  </span>
                )}
                <span className="text-muted-foreground">
                  Last {currency} {chips.currentPrice.toFixed(2)}
                </span>
              </div>
            )}
          </div>

          {chipsQuery.isLoading ? (
            <div className="flex items-center gap-2 py-5 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Estimating historical cost distribution…
            </div>
          ) : chipsQuery.isError ? (
            <div className="flex items-center justify-between gap-2 py-2 text-xs text-muted-foreground">
              <span>Unable to load cost distribution for {symbol} right now.</span>
              <button type="button" onClick={() => chipsQuery.refetch()} className="text-primary font-semibold hover:underline">
                Retry
              </button>
            </div>
          ) : !chips?.available ? (
            <p className="py-2 text-xs text-muted-foreground">
              Cost distribution requires daily trading volume history for {symbol}.
            </p>
          ) : (
            <div className="grid gap-5 md:grid-cols-12">
              {/* Key metrics column */}
              <div className="space-y-4 md:col-span-5">
                <div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs text-muted-foreground">Profitable Positions</span>
                    <span className="text-lg font-bold text-bull tabular-nums">
                      {chips.profitRatio != null ? (
                        <RollingNumber value={`${chips.profitRatio.toFixed(1)}%`} />
                      ) : (
                        "—"
                      )}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-bear/30">
                    <div
                      className="h-full rounded-full bg-bull transition-all"
                      style={{ width: `${Math.max(0, Math.min(100, chips.profitRatio ?? 0))}%` }}
                    />
                  </div>
                  <div className="mt-1 flex justify-between text-[0.625rem] text-muted-foreground">
                    <span className="text-bull">In Profit</span>
                    <span className="text-bear">Overhead Supply</span>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border/50 pt-3">
                  <div>
                    <dt className="text-[0.625rem] text-muted-foreground">Average Cost</dt>
                    <dd className="mt-0.5 text-sm font-bold tabular-nums">
                      {chips.averageCost != null ? `${currency} ${chips.averageCost.toFixed(2)}` : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[0.625rem] text-muted-foreground">Peak Cost (POC)</dt>
                    <dd className="mt-0.5 text-sm font-bold text-primary tabular-nums">
                      {chips.peakCost != null ? `${currency} ${chips.peakCost.toFixed(2)}` : "—"}
                    </dd>
                  </div>
                  {chips.band70 && (
                    <div>
                      <dt className="text-[0.625rem] text-muted-foreground">70% Cost Band</dt>
                      <dd className="mt-0.5 text-xs font-semibold tabular-nums">
                        {chips.band70.low.toFixed(2)} – {chips.band70.high.toFixed(2)}
                      </dd>
                      {chips.band70.concentrationPercent != null && (
                        <span className="text-[0.625rem] text-muted-foreground">
                          Overlap {chips.band70.concentrationPercent.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  )}
                  {chips.band90 && (
                    <div>
                      <dt className="text-[0.625rem] text-muted-foreground">90% Cost Band</dt>
                      <dd className="mt-0.5 text-xs font-semibold tabular-nums">
                        {chips.band90.low.toFixed(2)} – {chips.band90.high.toFixed(2)}
                      </dd>
                      {chips.band90.concentrationPercent != null && (
                        <span className="text-[0.625rem] text-muted-foreground">
                          Overlap {chips.band90.concentrationPercent.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  )}
                </dl>
                {chips.basis && <p className="text-[0.625rem] text-muted-foreground">{chips.basis}</p>}
              </div>

              {/* Horizontal cost histogram */}
              <div className="md:col-span-7">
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
                        <div className="h-3 flex-1 overflow-hidden rounded-sm bg-muted/40">
                          <div
                            className="h-full rounded-sm"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: isPeak
                                ? "hsl(var(--primary))"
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
      )}
    </div>
  );
}
