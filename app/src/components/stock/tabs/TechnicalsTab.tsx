import { RollingNumber } from "@/components/shared/RollingNumber";
import { useState } from "react";
import { Loader2, TrendingUp, TrendingDown, Minus, Play } from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useIndicator } from "@/hooks/useIndicator";
import { useVolumeProfile } from "@/hooks/useVolumeProfile";
import { useBacktest } from "@/hooks/useBacktest";
import type { BacktestStrategy } from "@/api/backtestApi";
import { fx } from "@/lib/chartPalette";

const Eyebrow = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground mb-2">{children}</p>
);

interface Props {
  symbol: string;
  currency: string;
}

export function TechnicalsTab({ symbol, currency }: Props) {
  return (
    <div className="space-y-8">
      <IndicatorReadouts symbol={symbol} />
      <VolumeProfileSection symbol={symbol} currency={currency} />
      <BacktesterSection symbol={symbol} />
    </div>
  );
}

// ── Indicator readouts ─────────────────────────────────────────────────

function IndicatorReadouts({ symbol }: { symbol: string }) {
  const { indicator: rsi, isLoading: rsiLoading } = useIndicator(symbol, "RSI", { period: 14 });
  const { indicator: sma20, isLoading: sma20Loading } = useIndicator(symbol, "SMA", { period: 20 });
  const { indicator: sma50, isLoading: sma50Loading } = useIndicator(symbol, "SMA", { period: 50 });
  const { indicator: macd, isLoading: macdLoading } = useIndicator(symbol, "MACD", {});

  const rsiValue = typeof rsi?.latest === "number" ? rsi.latest : null;
  const sma20Value = typeof sma20?.latest === "number" ? sma20.latest : null;
  const sma50Value = typeof sma50?.latest === "number" ? sma50.latest : null;
  const macdLatest = macd?.latest && typeof macd.latest === "object" ? macd.latest : null;

  const rsiState = rsiValue == null ? null : rsiValue >= 70 ? "Overbought" : rsiValue <= 30 ? "Oversold" : "Neutral";
  const rsiColor = rsiState === "Overbought" ? fx.weak : rsiState === "Oversold" ? fx.strong : fx.ok;

  const smaCross = sma20Value != null && sma50Value != null ? (sma20Value > sma50Value ? "bullish" : sma20Value < sma50Value ? "bearish" : "flat") : null;

  const isLoading = rsiLoading || sma20Loading || sma50Loading || macdLoading;

  return (
    <div>
      <Eyebrow>Indicators</Eyebrow>
      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground border-t border-border/60 pt-3">
          <Loader2 className="h-3 w-3 animate-spin" /> Loading indicators…
        </div>
      ) : (
        <div className="border-t border-border/60 divide-y divide-border/40">
          <div className="flex items-center justify-between py-3">
            <div>
              <p className="text-xs font-semibold">RSI (14)</p>
              <p className="text-[0.625rem] text-muted-foreground">Relative Strength Index</p>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold tabular"><RollingNumber value={rsiValue != null ? rsiValue.toFixed(2) : "—"} /></p>
              {rsiState && <Badge variant="outline" className="text-[0.5625rem]" style={{ color: rsiColor, borderColor: `${rsiColor}55` }}>{rsiState}</Badge>}
            </div>
          </div>

          <div className="flex items-center justify-between py-3">
            <div>
              <p className="text-xs font-semibold">SMA 20 vs SMA 50</p>
              <p className="text-[0.625rem] text-muted-foreground">Trend crossover</p>
            </div>
            <div className="text-right flex items-center gap-1.5">
              {smaCross === "bullish" && <><TrendingUp className="h-3.5 w-3.5" style={{ color: fx.strong }} /><span className="text-xs font-semibold" style={{ color: fx.strong }}>Bullish</span></>}
              {smaCross === "bearish" && <><TrendingDown className="h-3.5 w-3.5" style={{ color: fx.weak }} /><span className="text-xs font-semibold" style={{ color: fx.weak }}>Bearish</span></>}
              {smaCross === "flat" && <><Minus className="h-3.5 w-3.5 text-muted-foreground" /><span className="text-xs font-semibold text-muted-foreground">Flat</span></>}
              {smaCross == null && <span className="text-xs text-muted-foreground">—</span>}
            </div>
          </div>

          <div className="flex items-center justify-between py-3">
            <div>
              <p className="text-xs font-semibold">MACD (12, 26, 9)</p>
              <p className="text-[0.625rem] text-muted-foreground">Histogram: MACD line minus signal</p>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold tabular"><RollingNumber value={macdLatest?.histogram != null ? macdLatest.histogram.toFixed(2) : "—"} /></p>
              {macdLatest?.histogram != null && (
                <Badge variant="outline" className="text-[0.5625rem]" style={{ color: macdLatest.histogram >= 0 ? fx.strong : fx.weak, borderColor: `${macdLatest.histogram >= 0 ? fx.strong : fx.weak}55` }}>
                  {macdLatest.histogram >= 0 ? "Bullish" : "Bearish"}
                </Badge>
              )}
            </div>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground mt-2">Latest indicator date: {rsi?.timestamps?.at(-1)??"unavailable"}. RSI extremes and moving-average alignment are observations, not standalone buy/sell instructions. Confirm volume, reporting news and the price-history adjustment basis.</p>
      {sma20Value!=null&&sma50Value!=null&&sma50Value>0&&<p className="text-xs mt-1">20-day average relative to 50-day: <RollingNumber value={((sma20Value/sma50Value-1)*100).toFixed(2)} />%.</p>}
    </div>
  );
}

// ── Volume profile ──────────────────────────────────────────────────────

function VolumeProfileSection({ symbol, currency }: { symbol: string; currency: string }) {
  const { profile, isLoading } = useVolumeProfile(symbol);

  if (isLoading) {
    return (
      <div>
        <Eyebrow>Volume Profile (90 days)</Eyebrow>
        <div className="flex items-center gap-2 text-xs text-muted-foreground border-t border-border/60 pt-3">
          <Loader2 className="h-3 w-3 animate-spin" /> Building volume profile…
        </div>
      </div>
    );
  }
  if (!profile || profile.pointOfControl == null || profile.valueAreaLow == null || profile.valueAreaHigh == null || !profile.buckets?.length) {
    return (
      <div>
        <Eyebrow>Volume Profile (90 days)</Eyebrow>
        <p className="text-xs text-muted-foreground border-t border-border/60 pt-3">
          {profile?.caveat || `Not enough recorded trading volume on file for ${symbol} yet.`}
        </p>
      </div>
    );
  }

  const maxVolume = Math.max(...profile.buckets.map((b) => b.volume), 1);
  // Highest price bucket first, so it reads top-to-bottom like a price axis.
  const orderedBuckets = [...profile.buckets].reverse();
  const poc = profile.pointOfControl;
  const vaLow = profile.valueAreaLow;
  const vaHigh = profile.valueAreaHigh;

  return (
    <div>
      <Eyebrow>Volume Profile (90 days)</Eyebrow>
      <div className="border-t border-border/60 pt-3">
        <div className="flex items-center justify-between mb-3 text-[0.625rem] text-muted-foreground">
          <span>Point of control: <span className="font-semibold text-foreground tabular">{currency} <RollingNumber value={poc.toFixed(2)} /></span></span>
          <span>Value area: <span className="font-semibold text-foreground tabular">{currency} <RollingNumber value={vaLow.toFixed(2)} />–<RollingNumber value={vaHigh.toFixed(2)} /></span></span>
        </div>
        <div className="space-y-0.5">
          {orderedBuckets.map((b) => {
            const widthPct = Math.max(2, (b.volume / maxVolume) * 100);
            const inValueArea = b.priceMid >= vaLow && b.priceMid <= vaHigh;
            const isPoc = Math.abs(b.priceMid - poc) < 1e-6;
            return (
              <div key={`${b.priceLow}-${b.priceHigh}`} className="flex items-center gap-2 h-4">
                <span className="text-[0.5625rem] tabular text-muted-foreground w-14 text-right shrink-0"><RollingNumber value={b.priceMid.toFixed(2)} /></span>
                <div className="flex-1 h-full bg-muted/30 rounded-sm overflow-hidden">
                  <div
                    className="h-full rounded-sm"
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: isPoc ? fx.strong : inValueArea ? `${fx.strong}88` : `${fx.strong}33`,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
        <p className="text-[0.625rem] text-muted-foreground mt-3">{profile.caveat}</p>
      </div>
    </div>
  );
}

// ── Backtester ───────────────────────────────────────────────────────────

const STRATEGY_LABELS: Record<BacktestStrategy, string> = {
  sma_cross: "SMA Crossover",
  ema_cross: "EMA Crossover",
  rsi_reversion: "RSI Mean-Reversion",
  macd_cross: "MACD Signal Cross",
  boll_breakout: "Bollinger Breakout",
  kdj_cross: "KDJ Golden/Death Cross",
  sar_reversal: "Parabolic SAR Reversal",
  multi_signal: "Multi-Signal Confluence",
};

function BacktesterSection({ symbol }: { symbol: string }) {
  const [strategy, setStrategy] = useState<BacktestStrategy>("sma_cross");
  const [months, setMonths] = useState(12);
  const [feeBps, setFeeBps] = useState(20);
  const [slippageBps, setSlippageBps] = useState(10);
  const { runBacktest, result, isRunning, isError, error } = useBacktest();

  const handleRun = () => {
    const to = new Date();
    const from = new Date();
    from.setMonth(from.getMonth() - months);
    runBacktest({ symbol, strategy, feeBps, slippageBps, from: from.toISOString(), to: to.toISOString() });
  };

  const equityPoints = (result?.equityCurve ?? [])
    .filter((pt) => Number.isFinite(pt.value))
    .map((pt) => ({ date: String(pt.date).slice(0, 10), equity: pt.value }));

  return (
    <div className="border-t border-border/50 pt-5">
      <p className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-primary">
        Strategy Backtester
      </p>
      <Eyebrow>8-Strategy Quant Backtester</Eyebrow>
      <div className="flex flex-wrap gap-3 py-2 text-xs">
        <label className="text-muted-foreground">
          Fee (bps)
          <input
            aria-label="Backtest fee basis points"
            className="ml-2 w-16 rounded border border-border bg-background px-2 py-1 text-foreground tabular-nums"
            type="number"
            min={0}
            max={500}
            value={feeBps}
            onChange={(e) => setFeeBps(Number(e.target.value))}
          />
        </label>
        <label className="text-muted-foreground">
          Slippage (bps)
          <input
            aria-label="Backtest slippage basis points"
            className="ml-2 w-16 rounded border border-border bg-background px-2 py-1 text-foreground tabular-nums"
            type="number"
            min={0}
            max={500}
            value={slippageBps}
            onChange={(e) => setSlippageBps(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="border-t border-border/60 pt-3 space-y-4">
        <div className="flex items-center gap-2">
          <Select value={strategy} onValueChange={(v) => setStrategy(v as BacktestStrategy)}>
            <SelectTrigger className="h-9 text-xs flex-1"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(STRATEGY_LABELS) as BacktestStrategy[]).map((s) => (
                <SelectItem key={s} value={s} className="text-xs">{STRATEGY_LABELS[s]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={String(months)} onValueChange={(v) => setMonths(Number(v))}>
            <SelectTrigger className="h-9 text-xs w-24"><SelectValue /></SelectTrigger>
            <SelectContent>
              {[3, 6, 12, 24, 36].map((m) => (
                <SelectItem key={m} value={String(m)} className="text-xs">
                  <RollingNumber value={m} />mo
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" onClick={handleRun} disabled={isRunning} className="h-9 shrink-0 bg-primary text-primary-foreground hover:bg-primary/90">
            {isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          </Button>
        </div>

        {isError && (
          <p className="text-xs text-bear">
            {error instanceof Error ? error.message : "Backtest failed — not enough history for this range."}
          </p>
        )}

        {result && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <StatBox
                label="Strategy Return"
                value={`${result.metrics.totalReturnPercent >= 0 ? "+" : ""}${result.metrics.totalReturnPercent.toFixed(2)}%`}
                positive={result.metrics.totalReturnPercent >= 0}
              />
              <StatBox
                label="Buy & Hold"
                value={`${result.metrics.buyHoldReturnPercent >= 0 ? "+" : ""}${result.metrics.buyHoldReturnPercent.toFixed(2)}%`}
                positive={result.metrics.buyHoldReturnPercent >= 0}
              />
              <StatBox
                label="Win Rate"
                value={result.metrics.winRate != null ? `${result.metrics.winRate.toFixed(0)}%` : "—"}
              />
              <StatBox
                label="Max Drawdown"
                value={`-${result.metrics.maxDrawdownPercent.toFixed(2)}%`}
                positive={false}
              />
              {result.metrics.annualizedReturnPercent != null && (
                <StatBox
                  label="Annualized (CAGR)"
                  value={`${result.metrics.annualizedReturnPercent >= 0 ? "+" : ""}${result.metrics.annualizedReturnPercent.toFixed(2)}%`}
                  positive={result.metrics.annualizedReturnPercent >= 0}
                />
              )}
              {result.metrics.sharpeRatio != null && (
                <StatBox
                  label="Sharpe Ratio"
                  value={result.metrics.sharpeRatio.toFixed(2)}
                  positive={result.metrics.sharpeRatio >= 0}
                />
              )}
              {result.metrics.sortinoRatio != null && (
                <StatBox label="Sortino Ratio" value={result.metrics.sortinoRatio.toFixed(2)} />
              )}
              {result.metrics.profitFactor != null && (
                <StatBox
                  label="Profit Factor"
                  value={`${result.metrics.profitFactor.toFixed(2)}×`}
                  positive={result.metrics.profitFactor >= 1}
                />
              )}
              {result.metrics.calmarRatio != null && (
                <StatBox label="Calmar Ratio" value={result.metrics.calmarRatio.toFixed(2)} />
              )}
              {result.metrics.expectancyPercent != null && (
                <StatBox
                  label="Expectancy / Trade"
                  value={`${result.metrics.expectancyPercent >= 0 ? "+" : ""}${result.metrics.expectancyPercent.toFixed(2)}%`}
                  positive={result.metrics.expectancyPercent >= 0}
                />
              )}
              {result.metrics.volatilityPercent != null && (
                <StatBox label="Volatility (ann.)" value={`${result.metrics.volatilityPercent.toFixed(2)}%`} />
              )}
              {result.metrics.bestTradePercent != null && result.metrics.worstTradePercent != null && (
                <StatBox
                  label="Best / Worst Trade"
                  value={`${result.metrics.bestTradePercent.toFixed(1)}% / ${result.metrics.worstTradePercent.toFixed(1)}%`}
                />
              )}
            </div>

            {equityPoints.length >= 2 && (
              <div className="border-t border-border/50 pt-3">
                <p className="mb-2 text-[0.6875rem] font-semibold text-muted-foreground">
                  Simulated Equity Curve (marked to each session close)
                </p>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={equityPoints} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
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
                        tickFormatter={(v) => Intl.NumberFormat("en", { notation: "compact" }).format(Number(v))}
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
                      <Area
                        type="monotone"
                        dataKey="equity"
                        name="Strategy"
                        stroke="hsl(var(--primary))"
                        fill="hsl(var(--primary))"
                        fillOpacity={0.14}
                        strokeWidth={2}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <p className="text-[0.625rem] text-muted-foreground">
              <RollingNumber value={result.metrics.totalTrades} /> trade{result.metrics.totalTrades === 1 ? "" : "s"} · {result.caveat}
            </p>

            {result.trades.length > 0 && (
              <div className="border-t border-border/40 divide-y divide-border/30">
                {result.trades.slice(-6).reverse().map((t, i) => (
                  <div key={i} className="flex items-center justify-between py-2">
                    <span className="text-[0.625rem] text-muted-foreground">
                      {new Date(t.entryDate).toLocaleDateString()} → {new Date(t.exitDate).toLocaleDateString()} ({t.holdingDays}d)
                    </span>
                    <span className={`text-xs font-semibold tabular ${t.returnPercent >= 0 ? "text-bull" : "text-bear"}`}>
                      {t.returnPercent >= 0 ? "+" : ""}
                      <RollingNumber value={t.returnPercent.toFixed(2)} />%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function StatBox({ label, value, positive }: { label: string; value: string; positive?: boolean }) {
  const color = positive === undefined ? undefined : positive ? fx.strong : fx.weak;
  return (
    <div className="bg-muted/30 rounded-lg p-2.5">
      <p className="text-[0.5625rem] text-muted-foreground mb-0.5">{label}</p>
      <p className="text-sm font-bold tabular" style={color ? { color } : undefined}>{value}</p>
    </div>
  );
}
