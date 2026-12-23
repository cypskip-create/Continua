import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from "recharts";
import { Loader2, Play, Plus, Sliders, Trash2, TrendingUp, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  runVisualStrategyBacktest,
  type VisualConditionCard,
  type VisualStrategyOperand,
  type VisualStrategyResponse,
} from "@/api/moomooEngine";

const FIELD_OPTIONS = [
  { id: "PRICE", label: "Close Price", hasPeriod: false },
  { id: "SMA", label: "SMA", hasPeriod: true, defaultPeriod: 20 },
  { id: "EMA", label: "EMA", hasPeriod: true, defaultPeriod: 12 },
  { id: "RSI", label: "RSI", hasPeriod: true, defaultPeriod: 14 },
  { id: "MACD", label: "MACD Line", hasPeriod: false },
  { id: "MACDSIGNAL", label: "MACD Signal", hasPeriod: false },
  { id: "KDJ_K", label: "KDJ K", hasPeriod: true, defaultPeriod: 9 },
  { id: "KDJ_D", label: "KDJ D", hasPeriod: true, defaultPeriod: 9 },
  { id: "BOLL_UPPER", label: "BOLL Upper", hasPeriod: true, defaultPeriod: 20 },
  { id: "BOLL_LOWER", label: "BOLL Lower", hasPeriod: true, defaultPeriod: 20 },
  { id: "SUPERTREND", label: "SuperTrend", hasPeriod: true, defaultPeriod: 10 },
  { id: "VWAP", label: "VWAP", hasPeriod: false },
  { id: "VOLUME", label: "Volume", hasPeriod: false },
  { id: "AVG_VOL", label: "Avg Volume", hasPeriod: true, defaultPeriod: 20 },
  { id: "VALUE", label: "Fixed Number", hasPeriod: false },
];

const OP_OPTIONS: Array<{ id: VisualConditionCard["op"]; label: string }> = [
  { id: "crosses_above", label: "Crosses Above" },
  { id: "crosses_below", label: "Crosses Below" },
  { id: ">", label: "Greater Than (>)" },
  { id: ">=", label: "At Least (≥)" },
  { id: "<", label: "Less Than (<)" },
  { id: "<=", label: "At Most (≤)" },
];

interface StrategyTemplate {
  name: string;
  summary: string;
  entryLogic: "ALL" | "ANY";
  exitLogic: "ALL" | "ANY";
  entryConditions: VisualConditionCard[];
  exitConditions: VisualConditionCard[];
  stopLossPercent: number | null;
  takeProfitPercent: number | null;
}

const TEMPLATES: StrategyTemplate[] = [
  {
    name: "Golden Cross Trend",
    summary: "Enter when SMA(10) crosses above SMA(30) with RSI below 70; exit on bearish cross or 8% stop-loss.",
    entryLogic: "ALL",
    exitLogic: "ANY",
    entryConditions: [
      { left: { field: "SMA", period: 10 }, op: "crosses_above", right: { field: "SMA", period: 30 } },
      { left: { field: "RSI", period: 14 }, op: "<", right: { field: "VALUE", value: 70 } },
    ],
    exitConditions: [
      { left: { field: "SMA", period: 10 }, op: "crosses_below", right: { field: "SMA", period: 30 } },
    ],
    stopLossPercent: 8,
    takeProfitPercent: 20,
  },
  {
    name: "RSI Oversold Rebound",
    summary: "Buy NSE pullbacks when RSI(14) drops below 32 near Bollinger Lower; take profit at RSI > 68.",
    entryLogic: "ALL",
    exitLogic: "ANY",
    entryConditions: [
      { left: { field: "RSI", period: 14 }, op: "<", right: { field: "VALUE", value: 32 } },
      { left: { field: "PRICE" }, op: "<=", right: { field: "BOLL_LOWER", period: 20 } },
    ],
    exitConditions: [
      { left: { field: "RSI", period: 14 }, op: ">", right: { field: "VALUE", value: 68 } },
    ],
    stopLossPercent: 7,
    takeProfitPercent: 16,
  },
  {
    name: "SuperTrend Momentum",
    summary: "Ride trend breakouts when Close crosses above SuperTrend(10) on above-average volume.",
    entryLogic: "ALL",
    exitLogic: "ANY",
    entryConditions: [
      { left: { field: "PRICE" }, op: "crosses_above", right: { field: "SUPERTREND", period: 10 } },
      { left: { field: "VOLUME" }, op: ">", right: { field: "AVG_VOL", period: 20 } },
    ],
    exitConditions: [
      { left: { field: "PRICE" }, op: "crosses_below", right: { field: "SUPERTREND", period: 10 } },
    ],
    stopLossPercent: 6,
    takeProfitPercent: 25,
  },
  {
    name: "MACD + VWAP Institutional Flow",
    summary: "Enter when MACD crosses above Signal while price trades above VWAP.",
    entryLogic: "ALL",
    exitLogic: "ANY",
    entryConditions: [
      { left: { field: "MACD" }, op: "crosses_above", right: { field: "MACDSIGNAL" } },
      { left: { field: "PRICE" }, op: ">", right: { field: "VWAP" } },
    ],
    exitConditions: [
      { left: { field: "MACD" }, op: "crosses_below", right: { field: "MACDSIGNAL" } },
    ],
    stopLossPercent: 8,
    takeProfitPercent: 18,
  },
];

function asOperand(v: VisualStrategyOperand | number): VisualStrategyOperand {
  return typeof v === "number" ? { field: "VALUE", value: v } : v;
}

function OperandEditor({
  operand,
  onChange,
}: {
  operand: VisualStrategyOperand | number;
  onChange: (next: VisualStrategyOperand) => void;
}) {
  const op = asOperand(operand);
  const currentField = op.field || "VALUE";
  const meta = FIELD_OPTIONS.find((f) => f.id === currentField) ?? FIELD_OPTIONS[0];
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <select
        value={currentField}
        onChange={(e) => {
          const nextField = e.target.value;
          const nextMeta = FIELD_OPTIONS.find((f) => f.id === nextField);
          if (nextField === "VALUE") {
            onChange({ field: "VALUE", value: 30 });
          } else {
            onChange({
              field: nextField,
              ...(nextMeta?.hasPeriod ? { period: nextMeta.defaultPeriod ?? 14 } : {}),
            });
          }
        }}
        className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
      >
        {FIELD_OPTIONS.map((f) => (
          <option key={f.id} value={f.id}>{f.label}</option>
        ))}
      </select>
      {currentField === "VALUE" ? (
        <input
          type="number"
          step="any"
          value={op.value ?? 0}
          onChange={(e) => onChange({ field: "VALUE", value: Number(e.target.value) })}
          className="h-8 w-20 rounded-lg border border-border bg-background px-2 text-xs tabular text-foreground"
        />
      ) : meta.hasPeriod ? (
        <input
          type="number"
          min={2}
          max={200}
          value={op.period ?? meta.defaultPeriod ?? 14}
          onChange={(e) => onChange({ field: currentField, period: Math.max(2, Math.min(200, Number(e.target.value) || 14)) })}
          title="Lookback period"
          className="h-8 w-16 rounded-lg border border-border bg-background px-2 text-xs tabular text-foreground"
        />
      ) : null}
    </div>
  );
}

export function MoomooStrategyBuilder({ symbol, exchange = "NSE", currency = "KES" }: { symbol: string; exchange?: string; currency?: string }) {
  const [name, setName] = useState(TEMPLATES[0].name);
  const [entryLogic, setEntryLogic] = useState<"ALL" | "ANY">(TEMPLATES[0].entryLogic);
  const [exitLogic, setExitLogic] = useState<"ALL" | "ANY">(TEMPLATES[0].exitLogic);
  const [entryCards, setEntryCards] = useState<VisualConditionCard[]>(TEMPLATES[0].entryConditions);
  const [exitCards, setExitCards] = useState<VisualConditionCard[]>(TEMPLATES[0].exitConditions);
  const [stopLoss, setStopLoss] = useState<string>("8");
  const [takeProfit, setTakeProfit] = useState<string>("20");
  const [capital, setCapital] = useState<string>("100000");
  const [includeNseFees, setIncludeNseFees] = useState(true);
  const [result, setResult] = useState<VisualStrategyResponse | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      runVisualStrategyBacktest({
        exchange,
        symbol,
        name,
        entryLogic,
        exitLogic,
        entryConditions: entryCards,
        exitConditions: exitCards,
        stopLossPercent: stopLoss.trim() ? Number(stopLoss) : null,
        takeProfitPercent: takeProfit.trim() ? Number(takeProfit) : null,
        initialCapital: Math.max(1000, Number(capital) || 100000),
        positionSizePercent: 95,
        feeBps: includeNseFees ? 210 : 0,
      }),
    onSuccess: (data) => setResult(data),
  });

  const applyTemplate = (t: StrategyTemplate) => {
    setName(t.name);
    setEntryLogic(t.entryLogic);
    setExitLogic(t.exitLogic);
    setEntryCards(t.entryConditions);
    setExitCards(t.exitConditions);
    setStopLoss(t.stopLossPercent != null ? String(t.stopLossPercent) : "");
    setTakeProfit(t.takeProfitPercent != null ? String(t.takeProfitPercent) : "");
  };

  const updateCard = (
    list: VisualConditionCard[],
    setter: (next: VisualConditionCard[]) => void,
    idx: number,
    patch: Partial<VisualConditionCard>,
  ) => {
    setter(list.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };

  return (
    <div className="space-y-4">
      <div className="moomoo-panel p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold text-foreground">Visual Strategy Lab (Condition Cards)</h3>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Compose Moomoo-style Entry &amp; Exit Condition Cards and backtest deterministically on recorded {symbol} bars.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending || entryCards.length === 0}
            className="gap-1.5 rounded-full"
          >
            {mutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Run {symbol} Backtest
          </Button>
        </div>

        {/* Templates */}
        <div className="flex flex-wrap gap-1.5">
          {TEMPLATES.map((t) => (
            <button
              key={t.name}
              type="button"
              onClick={() => applyTemplate(t)}
              className={`px-2.5 py-1 rounded-full text-[0.6875rem] font-medium border transition-colors ${
                name === t.name
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-muted/50 text-muted-foreground border-border/60 hover:text-foreground"
              }`}
            >
              {t.name}
            </button>
          ))}
        </div>

        {/* Entry Condition Cards */}
        <div className="space-y-2 border-t border-border/60 pt-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-bull uppercase tracking-wider">Entry Conditions (Buy)</span>
              <select
                value={entryLogic}
                onChange={(e) => setEntryLogic(e.target.value as "ALL" | "ANY")}
                className="h-7 rounded-md border border-border bg-muted/50 px-2 text-[0.6875rem] text-foreground"
              >
                <option value="ALL">Match ALL cards</option>
                <option value="ANY">Match ANY card</option>
              </select>
            </div>
            {entryCards.length < 6 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1"
                onClick={() => setEntryCards([...entryCards, { left: { field: "RSI", period: 14 }, op: "<", right: { field: "VALUE", value: 40 } }])}
              >
                <Plus className="h-3 w-3" /> Add Card
              </Button>
            )}
          </div>
          {entryCards.map((card, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-muted/40 border border-border/60">
              <OperandEditor operand={card.left} onChange={(left) => updateCard(entryCards, setEntryCards, idx, { left })} />
              <select
                value={card.op}
                onChange={(e) => updateCard(entryCards, setEntryCards, idx, { op: e.target.value as VisualConditionCard["op"] })}
                className="h-8 rounded-lg border border-border bg-background px-2 text-xs font-medium text-primary"
              >
                {OP_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>{o.label}</option>
                ))}
              </select>
              <OperandEditor operand={card.right} onChange={(right) => updateCard(entryCards, setEntryCards, idx, { right })} />
              {entryCards.length > 1 && (
                <button
                  type="button"
                  aria-label="Remove entry card"
                  onClick={() => setEntryCards(entryCards.filter((_, i) => i !== idx))}
                  className="ml-auto p-1.5 text-muted-foreground hover:text-bear"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Exit Condition Cards */}
        <div className="space-y-2 border-t border-border/60 pt-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-bear uppercase tracking-wider">Exit Conditions (Sell)</span>
              <select
                value={exitLogic}
                onChange={(e) => setExitLogic(e.target.value as "ALL" | "ANY")}
                className="h-7 rounded-md border border-border bg-muted/50 px-2 text-[0.6875rem] text-foreground"
              >
                <option value="ANY">Match ANY card</option>
                <option value="ALL">Match ALL cards</option>
              </select>
            </div>
            {exitCards.length < 6 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1"
                onClick={() => setExitCards([...exitCards, { left: { field: "RSI", period: 14 }, op: ">", right: { field: "VALUE", value: 70 } }])}
              >
                <Plus className="h-3 w-3" /> Add Card
              </Button>
            )}
          </div>
          {exitCards.length === 0 ? (
            <p className="text-xs text-muted-foreground">No technical exit rule — exits will trigger on Stop-Loss / Take-Profit only.</p>
          ) : (
            exitCards.map((card, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-muted/40 border border-border/60">
                <OperandEditor operand={card.left} onChange={(left) => updateCard(exitCards, setExitCards, idx, { left })} />
                <select
                  value={card.op}
                  onChange={(e) => updateCard(exitCards, setExitCards, idx, { op: e.target.value as VisualConditionCard["op"] })}
                  className="h-8 rounded-lg border border-border bg-background px-2 text-xs font-medium text-primary"
                >
                  {OP_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </select>
                <OperandEditor operand={card.right} onChange={(right) => updateCard(exitCards, setExitCards, idx, { right })} />
                <button
                  type="button"
                  aria-label="Remove exit card"
                  onClick={() => setExitCards(exitCards.filter((_, i) => i !== idx))}
                  className="ml-auto p-1.5 text-muted-foreground hover:text-bear"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Risk & Execution Controls */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-border/60 pt-3">
          <label className="space-y-1">
            <span className="text-[0.6875rem] text-muted-foreground block">Initial Capital ({currency})</span>
            <input
              type="number"
              min={1000}
              value={capital}
              onChange={(e) => setCapital(e.target.value)}
              className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs tabular text-foreground"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[0.6875rem] text-muted-foreground block">Stop-Loss (%)</span>
            <input
              type="number"
              min={1}
              max={90}
              placeholder="None"
              value={stopLoss}
              onChange={(e) => setStopLoss(e.target.value)}
              className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs tabular text-foreground"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[0.6875rem] text-muted-foreground block">Take-Profit (%)</span>
            <input
              type="number"
              min={1}
              max={500}
              placeholder="None"
              value={takeProfit}
              onChange={(e) => setTakeProfit(e.target.value)}
              className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs tabular text-foreground"
            />
          </label>
          <label className="flex items-center gap-2 pt-4 cursor-pointer">
            <input
              type="checkbox"
              checked={includeNseFees}
              onChange={(e) => setIncludeNseFees(e.target.checked)}
              className="rounded border-border accent-primary"
            />
            <span className="text-xs text-muted-foreground">NSE Fees (2.1%)</span>
          </label>
        </div>

        {mutation.isError && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-bear/10 border border-bear/30 text-xs text-bear">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{mutation.error instanceof Error ? mutation.error.message : "Failed to run strategy simulation."}</span>
          </div>
        )}
      </div>

      {/* Results Panel */}
      {result && (
        <div className="moomoo-panel p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <TrendingUp className="h-4 w-4 text-primary" />
                {result.name} · {result.symbol} ({result.barsEvaluated} sessions)
              </h4>
              <p className="text-[0.6875rem] text-muted-foreground">{result.basis}</p>
            </div>
            <div className="text-right tabular">
              <div className={`text-lg font-bold ${result.totalReturnPercent >= 0 ? "text-bull" : "text-bear"}`}>
                {result.totalReturnPercent >= 0 ? "+" : ""}{result.totalReturnPercent.toFixed(2)}%
              </div>
              <div className="text-[0.6875rem] text-muted-foreground">
                Final: {currency} {result.finalEquity.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-muted/40">
              <div className="text-[0.65rem] text-muted-foreground">Buy &amp; Hold</div>
              <div className={`font-semibold tabular ${result.buyAndHoldReturnPercent >= 0 ? "text-bull" : "text-bear"}`}>
                {result.buyAndHoldReturnPercent >= 0 ? "+" : ""}{result.buyAndHoldReturnPercent.toFixed(2)}%
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-muted/40">
              <div className="text-[0.65rem] text-muted-foreground">Alpha vs B&amp;H</div>
              <div className={`font-semibold tabular ${result.alphaPercent >= 0 ? "text-bull" : "text-bear"}`}>
                {result.alphaPercent >= 0 ? "+" : ""}{result.alphaPercent.toFixed(2)}%
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-muted/40">
              <div className="text-[0.65rem] text-muted-foreground">Max Drawdown</div>
              <div className="font-semibold tabular text-bear">-{result.maxDrawdownPercent.toFixed(2)}%</div>
            </div>
            <div className="p-2.5 rounded-xl bg-muted/40">
              <div className="text-[0.65rem] text-muted-foreground">Sharpe / Sortino</div>
              <div className="font-semibold tabular text-foreground">{result.sharpeRatio.toFixed(2)} / {result.sortinoRatio.toFixed(2)}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-muted/40">
              <div className="text-[0.65rem] text-muted-foreground">Win Rate ({result.tradeCount})</div>
              <div className="font-semibold tabular text-foreground">{result.winRatePercent.toFixed(1)}%</div>
            </div>
            <div className="p-2.5 rounded-xl bg-muted/40">
              <div className="text-[0.65rem] text-muted-foreground">Profit Factor</div>
              <div className="font-semibold tabular text-foreground">{result.profitFactor.toFixed(2)}</div>
            </div>
          </div>

          {result.equityCurve.length > 2 && (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={result.equityCurve} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="stratEqFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.4} />
                  <XAxis
                    dataKey="timestamp"
                    tickFormatter={(v) => (typeof v === "string" ? v.slice(5, 10) : "")}
                    tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                    minTickGap={30}
                  />
                  <YAxis
                    tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                    tickFormatter={(v) => `${(Number(v) / 1000).toFixed(0)}k`}
                    width={46}
                  />
                  <ReferenceLine y={result.initialCapital} stroke="hsl(var(--muted-foreground))" strokeDasharray="3 3" opacity={0.5} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "hsl(var(--popover))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: "10px",
                      fontSize: "11px",
                    }}
                    formatter={(value: unknown) => [`${currency} ${Number(value).toLocaleString()}`, "Equity"]}
                    labelFormatter={(label) => (typeof label === "string" ? label.slice(0, 10) : "")}
                  />
                  <Area type="monotone" dataKey="equity" stroke="hsl(var(--primary))" fill="url(#stratEqFill)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}

          {result.trades.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular">
                <thead>
                  <tr className="border-b border-border text-muted-foreground text-left">
                    <th className="py-1.5 pr-3">Entry</th>
                    <th className="py-1.5 pr-3">Exit</th>
                    <th className="py-1.5 pr-3 text-right">Entry Px</th>
                    <th className="py-1.5 pr-3 text-right">Exit Px</th>
                    <th className="py-1.5 pr-3 text-right">Return</th>
                    <th className="py-1.5 text-right">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {result.trades.slice(-10).reverse().map((t, idx) => (
                    <tr key={idx} className="border-b border-border/50">
                      <td className="py-1.5 pr-3">{t.entryDate?.slice(0, 10) ?? "—"}</td>
                      <td className="py-1.5 pr-3">{t.exitDate?.slice(0, 10) ?? "—"}</td>
                      <td className="py-1.5 pr-3 text-right">{t.entryPrice.toFixed(2)}</td>
                      <td className="py-1.5 pr-3 text-right">{t.exitPrice.toFixed(2)}</td>
                      <td className={`py-1.5 pr-3 text-right font-semibold ${t.returnPercent >= 0 ? "text-bull" : "text-bear"}`}>
                        {t.returnPercent >= 0 ? "+" : ""}{t.returnPercent.toFixed(2)}%
                      </td>
                      <td className="py-1.5 text-right text-muted-foreground">{t.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
