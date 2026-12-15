import {SingleObservation} from '@/components/shared/SingleObservation';
import { chartScrubIndex } from "@/lib/chartScrub";
import { RollingNumber } from "@/components/shared/RollingNumber";
import { useId, useState, useMemo, useCallback, useRef } from "react";
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceDot,
} from "recharts";
import { Button } from "@/components/ui/button";
import { TrendingUp, TrendingDown } from "lucide-react";
import { usePortfolioHistory } from "@/hooks/usePortfolioHistory";

interface PerformancePoint {
  date: string;
  value: number; // real KES value at this point
  timestamp: number;
  cost?: number;
}

interface RobinhoodPerformanceChartProps {
  /** Current total portfolio value (real, from live prices). */
  totalValue: number;
  /** Total cost basis (real) — the anchor for the "ALL" timeframe, and the % denominator. */
  totalCost: number;
  /** Portfolio value as of yesterday's close (real, totalValue - todayGain) — the anchor for "1D". */
  dayStartValue: number;
  mode?: "value" | "performance";
  /** When true, mask absolute currency values (still show %). */
  hideValue?: boolean;
  /** Retained for API compatibility; charts never synthesize market data. */
  seed?: string;
  /** Compatibility prop; historical values use owner snapshots + real holdings price closes. */
  holdings?: { symbol: string; shares: number; avg_cost?: number; avgCost?: number }[];
}

const timeframes = [
  { label: "1D", days: 1 },
  { label: "1W", days: 7 },
  { label: "1M", days: 30 },
  { label: "3M", days: 90 },
  {
    label: "YTD",
    days: Math.max(
      1,
      Math.ceil(
        (Date.now() - new Date(new Date().getFullYear(), 0, 1).getTime()) /
          (24 * 60 * 60 * 1000),
      ),
    ),
  },
  { label: "1Y", days: 365 },
  { label: "ALL", days: 730 },
];

const haptic = (() => {
  let last = 0;
  return (ms = 8) => {
    const now = Date.now();
    if (now - last < 40) return;
    last = now;
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate(ms);
      } catch {
        /* Haptics are optional. */
      }
    }
  };
})();

export function RobinhoodPerformanceChart({
  totalValue,
  totalCost,
  dayStartValue,
  mode = "value",
  hideValue = false,
  seed: _seed = "",
  holdings,
}: RobinhoodPerformanceChartProps) {
  const [activeTimeframe, setActiveTimeframe] = useState("1M");
  const [hoverValue, setHoverValue] = useState<number | null>(null);
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const [hoverFraction, setHoverFraction] = useState<number | null>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const plotRef = useRef<HTMLDivElement | null>(null);

  // Recorded snapshots + continuous real-price holdings valuation history.
  const {
    points: realPoints,
    isLoading: realLoading,
    state: historyState,
    hasRealData,
    error: historyError,
    refetch: retryHistory,
  } = usePortfolioHistory(holdings ?? [], activeTimeframe);
  const useRealData =
    (historyState.kind === "point" || historyState.kind === "series") && hasRealData;

  const formatDateLabel = (date: Date, days: number): string =>
    date.toLocaleDateString("en-KE", {
      timeZone: "Africa/Nairobi",
      month: "short",
      day: "numeric",
      ...(days > 365 ? { year: "numeric" as const } : {}),
    });

  const realData = useMemo((): PerformancePoint[] => {
    if (!useRealData) return [];
    const windowDays =
      timeframes.find((t) => t.label === activeTimeframe)?.days ?? 30;
    return realPoints.map((p) => ({
      date: formatDateLabel(new Date(p.timestamp), windowDays),
      value: p.value,
      cost: p.cost,
      timestamp: p.timestamp,
    }));
  }, [useRealData, realPoints, activeTimeframe]);

  const rawData = useMemo(() => useRealData ? realData : [], [useRealData,realData]);

  // In "performance" mode every point is shown as % vs cost basis, so the chart's
  // shape reflects genuine cumulative return at each point in the chosen window,
  // rather than a value disconnected from what's actually being plotted.
  const chartData = useMemo(() => {
    if (mode !== "performance") return rawData;
    return rawData.map((p) => ({
      ...p,
      value: p.cost && p.cost>0 ? ((p.value - p.cost) / p.cost) * 100 : NaN,
    })).filter(p=>Number.isFinite(p.value));
  }, [rawData, mode]);

  const startOfWindow = chartData[0]?.value ?? 0;
  const endOfWindow = chartData[chartData.length - 1]?.value ?? 0;
  const displayValue =
    hoverValue ??
    (chartData.length
      ? endOfWindow
      : mode === "performance" && totalCost > 0
        ? ((totalValue - totalCost) / totalCost) * 100
        : totalValue);
  const changeInWindow = displayValue - startOfWindow;
  const changePercent =
    mode === "performance"
      ? changeInWindow
      : startOfWindow !== 0
        ? (changeInWindow / Math.abs(startOfWindow)) * 100
        : 0;
  // The up/down color and arrow always reflect the change *within the
  // selected window* (today's move for 1D, this month's for 1M, etc.) —
  // never the all-time cumulative return. changeInWindow's sign is the same
  // in both modes regardless of unit (KES vs % of cost basis), since it's
  // ultimately derived from the same underlying raw values — so this one
  // line is what keeps the Value and Performance tabs from disagreeing with
  // each other on the same timeframe.
  const isPositive = changeInWindow >= 0;

  const yAxisDomain = useMemo((): [number, number] | ["auto", "auto"] => {
    const vals = chartData
      .map((p) => p.value)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (!vals.length) return ["auto", "auto"];
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min;
    const pad = span > 0 ? span * 0.08 : Math.max(Math.abs(max) * 0.01, mode === "performance" ? 0.5 : 1);
    return [mode === "value" ? Math.max(0, min - pad) : min - pad, max + pad];
  }, [chartData, mode]);

  const tightYAxis =
    Array.isArray(yAxisDomain) &&
    typeof yAxisDomain[0] === "number" &&
    typeof yAxisDomain[1] === "number" &&
    (yAxisDomain[1] - yAxisDomain[0]) / Math.max(Math.abs(yAxisDomain[1]), 1) < 0.05;

  const lineColor = isPositive ? "hsl(var(--bull))" : "hsl(var(--bear))";
  const greyLineColor = "hsl(var(--muted-foreground))";
  const chartId = useId().replace(/:/g, "");
  const crosshairGradId = `perfChGrad-${chartId}-${activeTimeframe}-${mode}`;
  const fillId = `perfFill-${chartId}`;
  const crosshairFraction = hoverFraction ?? 1;

  const handlePointer = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const axisInset = hideValue ? 0 : 48;
    const idx = chartScrubIndex(event.clientX, rect.left, rect.width, chartData.length, axisInset);
    const point = chartData[idx];
    if (!point) return;
    const fraction = chartData.length > 1 ? idx / (chartData.length - 1) : 0;
    setHoverFraction(fraction);
    setHoverX(axisInset + Math.max(0, rect.width - axisInset) * fraction);
    setHoverValue(previous => { if (previous !== point.value) haptic(6); return point.value; });
    setHoverDate(point.date);
  }, [chartData, hideValue]);

  const handleLeave = useCallback(() => {
    setHoverValue(null);
    setHoverDate(null);
    setHoverFraction(null);
    setHoverX(null);
  }, []);

  const formatHero = (v: number) => {
    if (mode === "performance") return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
    if (hideValue) return "••••••";
    return `KES ${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  return (
    <div className="overflow-hidden px-4">
      {/* Hero */}
      <div className="mb-3">
        <div className="text-xl font-bold tracking-tight tabular-nums">
          <RollingNumber value={mode==='performance'&&!chartData.length?'—':formatHero(displayValue)} />
        </div>
        {chartData.length>=2&&<div
          className={`flex items-center gap-1 mt-0.5 text-[0.6875rem] ${isPositive ? "text-bull" : "text-bear"}`}
        >
          {isPositive ? (
            <TrendingUp className="h-3 w-3" />
          ) : (
            <TrendingDown className="h-3 w-3" />
          )}
          {mode === "value" ? (
            <>
              {!hideValue && (
                <span className="font-semibold">
                  {changeInWindow >= 0 ? "+" : "−"}KES{" "}
                  <RollingNumber value={Math.abs(changeInWindow).toLocaleString("en-US", {
                    minimumFractionDigits: 2, maximumFractionDigits: 2,
                  })} />
                </span>
              )}
              <span className={hideValue ? "font-semibold" : "opacity-80"}>
                {hideValue ? "" : "("}
                {changePercent >= 0 ? "+" : ""}
                <RollingNumber value={changePercent.toFixed(2)} />%{hideValue ? "" : ")"}
              </span>
            </>
          ) : (
            <span className="font-semibold">
              {changeInWindow >= 0 ? "+" : ""}
              <RollingNumber value={changeInWindow.toFixed(2)} />% in {activeTimeframe}
            </span>
          )}
          <span className="text-muted-foreground ml-1">
            {hoverDate || activeTimeframe}
          </span>
        </div>}
        {chartData.length<2&&<p className="text-xs text-muted-foreground mt-1">Period change unavailable until two dated observations exist.</p>}
      </div>

      {/* Chart */}
      <div
        ref={plotRef}
        className="relative h-[210px] -mx-4 touch-none select-none"
        onPointerDown={event => {if(chartData.length<2||(event.target as Element).closest('button,a,input,select,textarea,[role="button"]'))return;event.currentTarget.setPointerCapture(event.pointerId); handlePointer(event);}}
        onPointerMove={handlePointer}
        onPointerUp={event => {if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);handleLeave();}}
        onPointerCancel={handleLeave}
        onPointerLeave={event => {if(!event.currentTarget.hasPointerCapture(event.pointerId))handleLeave();}}
      >
        {hoverX !== null && <div aria-hidden="true" className="pointer-events-none absolute top-1 bottom-8 z-10 w-px bg-muted-foreground/50" style={{left: hoverX}}/>}
        {chartData.length===1?<SingleObservation date={new Date(chartData[0].timestamp).toISOString().slice(0,10)} valueLabel={formatHero(chartData[0].value)}/>: chartData.length >= 2 ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              margin={{ top: 5, right: 0, left: 0, bottom: 5 }}
            >
              <defs><linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={lineColor} stopOpacity={0.24}/><stop offset="100%" stopColor={lineColor} stopOpacity={0}/></linearGradient>
                <linearGradient
                  id={crosshairGradId}
                  x1="0"
                  y1="0"
                  x2="1"
                  y2="0"
                >
                  <stop offset={0} stopColor={lineColor} />
                  <stop offset={crosshairFraction} stopColor={lineColor} />
                  <stop offset={crosshairFraction} stopColor={greyLineColor} />
                  <stop offset={1} stopColor={greyLineColor} />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke="hsl(var(--border))"
                strokeDasharray="3 5"
                vertical={false}
              />
              <XAxis
                dataKey="timestamp"
                tickFormatter={timestamp => formatDateLabel(new Date(timestamp), timeframes.find(t => t.label === activeTimeframe)?.days ?? 30)}
                minTickGap={55}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: "0.625rem", fill: "hsl(var(--muted-foreground))" }}
              />
              <YAxis
                hide={hideValue}
                width={52}
                domain={yAxisDomain}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: "0.625rem", fill: "hsl(var(--muted-foreground))" }}
                tickFormatter={(v) =>
                  mode === "performance"
                    ? `${Number(v).toFixed(tightYAxis ? 1 : 0)}%`
                    : Intl.NumberFormat("en", {
                        notation: "compact",
                        maximumFractionDigits: tightYAxis ? 1 : 0,
                      }).format(v)
                }
              />
              <Tooltip
                content={() => null}
                cursor={false}
              />
              <Area
                type="linear"
                dataKey="value"
                fill={`url(#${fillId})`}
                stroke={`url(#${crosshairGradId})`}
                strokeWidth={1.75}
                dot={chartData.length===1?{r:4,fill:lineColor}:false}
                isAnimationActive={false}
                activeDot={false}
              />
              {hoverFraction !== null && hoverValue !== null && <ReferenceDot
                x={chartData[Math.round(hoverFraction * (chartData.length - 1))]?.timestamp}
                y={hoverValue}
                r={5}
                fill={lineColor}
                stroke="hsl(var(--background))"
                strokeWidth={2}
                ifOverflow="visible"
                style={{ pointerEvents: "none" }}
              />}
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center px-8 text-center text-xs text-muted-foreground">
{realLoading?"Opening recorded valuations…":historyError?<>Recorded history could not load. <button type="button" className="underline ml-1" onClick={()=>void retryHistory()}>Retry history</button></>:mode==='performance'&&rawData.length?'Percentage returns need a positive recorded cost basis.':historyState.message}
          </div>
        )}
      </div>

      {historyState.refreshError&&<p role="status" className="text-xs text-muted-foreground mt-2">Refresh failed. <button type="button" className="underline" onClick={()=>void retryHistory()}>Retry</button></p>}
      {/* Timeframe */}
      <div className="flex justify-between mt-3 border-t border-border pt-3">
        {timeframes.map((tf) => (
          <Button
            key={tf.label}
            variant="ghost"
            size="sm"
            onClick={() => {
              setActiveTimeframe(tf.label);
              handleLeave();
              haptic(5);
            }}
            className={`text-[0.6875rem] px-2.5 py-1 h-auto font-semibold rounded-full border transition-all ${
              activeTimeframe === tf.label
                ? "text-foreground border-foreground"
                : "text-muted-foreground border-transparent hover:text-foreground"
            }`}
          >
            {tf.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
