import { useMemo, useState } from "react";
import { Calculator, RefreshCw, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStockDirectory } from "@/hooks/useStockDirectory";
import { useLiveQuotes } from "@/hooks/useLiveQuotes";

const STORAGE_KEY = "continua-paper-trading-v1";
const INITIAL_CASH = 1_000_000; // KES 1,000,000 virtual NSE paper account
const NSE_FEE_RATE = 0.021; // ~2.1% typical NSE brokerage + CMA + CDS + ICF statutory fees

interface PaperPosition {
  symbol: string;
  shares: number;
  avgCost: number;
}

interface PaperOrder {
  id: string;
  side: "BUY" | "SELL";
  symbol: string;
  shares: number;
  price: number;
  fee: number;
  total: number;
  timestamp: string;
}

interface PaperAccountState {
  cash: number;
  positions: Record<string, PaperPosition>;
  orders: PaperOrder[];
}

function loadPaperState(): PaperAccountState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.cash === "number" && parsed?.positions && Array.isArray(parsed?.orders)) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return { cash: INITIAL_CASH, positions: {}, orders: [] };
}

function savePaperState(state: PaperAccountState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function PaperTradingDesk() {
  const { directory, symbols } = useStockDirectory();
  const { quotes } = useLiveQuotes(symbols, "NSE");
  const [account, setAccount] = useState<PaperAccountState>(() => loadPaperState());
  const [selectedSymbol, setSelectedSymbol] = useState("SCOM");
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [sharesInput, setSharesInput] = useState("1000");
  const [orderMessage, setOrderMessage] = useState<string | null>(null);

  // Position Averaging-Down & Target P&L Calculator state
  const [calcCurrentShares, setCalcCurrentShares] = useState("1000");
  const [calcCurrentAvg, setCalcCurrentAvg] = useState("20.00");
  const [calcAddShares, setCalcAddShares] = useState("1000");
  const [calcAddPrice, setCalcAddPrice] = useState("16.50");
  const [calcTargetPrice, setCalcTargetPrice] = useState("24.00");

  const priceBySymbol = useMemo(() => {
    const map = new Map<string, { price: number; name: string; changePercent: number | null }>();
    for (const s of directory) {
      const q = quotes[s.symbol];
      if (q && typeof q.lastPrice === "number" && Number.isFinite(q.lastPrice) && q.lastPrice > 0) {
        map.set(s.symbol.toUpperCase(), {
          price: q.lastPrice,
          name: s.name,
          changePercent: typeof q.changePercent === "number" ? q.changePercent : null,
        });
      }
    }
    return map;
  }, [directory, quotes]);

  const activeQuote = priceBySymbol.get(selectedSymbol.toUpperCase());
  const marketPrice = activeQuote?.price ?? 0;

  const positionRows = useMemo(() => {
    return Object.values(account.positions)
      .filter((p) => p.shares > 0)
      .map((p) => {
        const live = priceBySymbol.get(p.symbol)?.price ?? p.avgCost;
        const marketValue = p.shares * live;
        const costBasis = p.shares * p.avgCost;
        const pnl = marketValue - costBasis;
        const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
        return { ...p, live, marketValue, costBasis, pnl, pnlPct };
      })
      .sort((a, b) => b.marketValue - a.marketValue);
  }, [account.positions, priceBySymbol]);

  const totalHoldingsValue = positionRows.reduce((s, r) => s + r.marketValue, 0);
  const totalEquity = account.cash + totalHoldingsValue;
  const totalReturn = totalEquity - INITIAL_CASH;
  const totalReturnPct = (totalReturn / INITIAL_CASH) * 100;

  const executeOrder = () => {
    setOrderMessage(null);
    const sym = selectedSymbol.toUpperCase();
    const qty = Math.floor(Number(sharesInput));
    if (!Number.isFinite(qty) || qty <= 0) {
      setOrderMessage("Enter a positive integer share quantity (NSE board lot: 100+ shares).");
      return;
    }
    if (!marketPrice || marketPrice <= 0) {
      setOrderMessage(`No live quote available for ${sym} right now.`);
      return;
    }
    const gross = qty * marketPrice;
    const fee = gross * NSE_FEE_RATE;
    const next: PaperAccountState = {
      cash: account.cash,
      positions: { ...account.positions },
      orders: [...account.orders],
    };
    const existing = next.positions[sym];

    if (side === "BUY") {
      const totalCost = gross + fee;
      if (totalCost > next.cash) {
        setOrderMessage(`Insufficient virtual cash (need KES ${totalCost.toLocaleString(undefined, { maximumFractionDigits: 0 })}).`);
        return;
      }
      const prevShares = existing?.shares ?? 0;
      const prevCost = prevShares * (existing?.avgCost ?? 0);
      const newShares = prevShares + qty;
      next.positions[sym] = {
        symbol: sym,
        shares: newShares,
        avgCost: (prevCost + totalCost) / newShares,
      };
      next.cash -= totalCost;
      next.orders.unshift({
        id: `${Date.now()}`,
        side: "BUY",
        symbol: sym,
        shares: qty,
        price: marketPrice,
        fee,
        total: totalCost,
        timestamp: new Date().toISOString(),
      });
      setOrderMessage(`Simulated BUY ${qty.toLocaleString()} ${sym} @ KES ${marketPrice.toFixed(2)} (incl. 2.1% NSE fees).`);
    } else {
      if (!existing || existing.shares < qty) {
        setOrderMessage(`Not enough virtual ${sym} shares to sell (held: ${existing?.shares ?? 0}).`);
        return;
      }
      const proceeds = gross - fee;
      const remaining = existing.shares - qty;
      if (remaining <= 0) {
        delete next.positions[sym];
      } else {
        next.positions[sym] = { ...existing, shares: remaining };
      }
      next.cash += proceeds;
      next.orders.unshift({
        id: `${Date.now()}`,
        side: "SELL",
        symbol: sym,
        shares: qty,
        price: marketPrice,
        fee,
        total: proceeds,
        timestamp: new Date().toISOString(),
      });
      setOrderMessage(`Simulated SELL ${qty.toLocaleString()} ${sym} @ KES ${marketPrice.toFixed(2)} (net of 2.1% NSE fees).`);
    }

    next.orders = next.orders.slice(0, 50);
    setAccount(next);
    savePaperState(next);
  };

  const resetAccount = () => {
    const fresh: PaperAccountState = { cash: INITIAL_CASH, positions: {}, orders: [] };
    setAccount(fresh);
    savePaperState(fresh);
    setOrderMessage("Virtual paper trading account reset to KES 1,000,000.");
  };

  // Averaging-Down & Target Calculator metrics
  const curS = Math.max(0, Number(calcCurrentShares) || 0);
  const curA = Math.max(0, Number(calcCurrentAvg) || 0);
  const addS = Math.max(0, Number(calcAddShares) || 0);
  const addP = Math.max(0, Number(calcAddPrice) || 0);
  const tgtP = Math.max(0, Number(calcTargetPrice) || 0);
  const combinedShares = curS + addS;
  const combinedCost = curS * curA + addS * addP * (1 + NSE_FEE_RATE);
  const newAvgCost = combinedShares > 0 ? combinedCost / combinedShares : 0;
  const targetNetProceeds = combinedShares * tgtP * (1 - NSE_FEE_RATE);
  const targetNetPnl = targetNetProceeds - combinedCost;
  const targetNetPct = combinedCost > 0 ? (targetNetPnl / combinedCost) * 100 : 0;

  return (
    <div className="space-y-4">
      {/* Paper Account Overview */}
      <div className="moomoo-panel p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold text-foreground">NSE Paper Trading Simulator</h3>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Practice NSE entries &amp; exits against real live quotes with KES 1,000,000 virtual cash. No real money or broker orders.
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={resetAccount} className="gap-1.5 h-8 text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Reset Account
          </Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular">
          <div className="p-3 rounded-xl bg-muted/40">
            <div className="text-[0.65rem] text-muted-foreground">Total Virtual Equity</div>
            <div className="text-sm font-bold text-foreground mt-0.5">KES {totalEquity.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
          </div>
          <div className="p-3 rounded-xl bg-muted/40">
            <div className="text-[0.65rem] text-muted-foreground">Buying Power (Cash)</div>
            <div className="text-sm font-bold text-foreground mt-0.5">KES {account.cash.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
          </div>
          <div className="p-3 rounded-xl bg-muted/40">
            <div className="text-[0.65rem] text-muted-foreground">Holdings Value</div>
            <div className="text-sm font-bold text-foreground mt-0.5">KES {totalHoldingsValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
          </div>
          <div className="p-3 rounded-xl bg-muted/40">
            <div className="text-[0.65rem] text-muted-foreground">Simulated P&amp;L</div>
            <div className={`text-sm font-bold mt-0.5 flex items-center gap-1 ${totalReturn >= 0 ? "text-bull" : "text-bear"}`}>
              {totalReturn >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
              {totalReturn >= 0 ? "+" : ""}{totalReturnPct.toFixed(2)}%
            </div>
          </div>
        </div>

        {/* Simulated Order Ticket */}
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end border-t border-border/60 pt-3">
          <div className="space-y-1">
            <span className="text-[0.65rem] text-muted-foreground block">NSE Ticker</span>
            <select
              value={selectedSymbol}
              onChange={(e) => setSelectedSymbol(e.target.value)}
              className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
            >
              {directory.slice(0, 65).map((s) => {
                const live = priceBySymbol.get(s.symbol.toUpperCase());
                return (
                  <option key={s.symbol} value={s.symbol}>
                    {s.symbol} — {live ? `KES ${live.price.toFixed(2)}` : s.name}
                  </option>
                );
              })}
            </select>
          </div>
          <div className="space-y-1">
            <span className="text-[0.65rem] text-muted-foreground block">Action</span>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setSide("BUY")}
                className={`h-9 rounded-lg text-xs font-semibold border transition-colors ${side === "BUY" ? "bg-bull text-white border-bull" : "bg-muted/40 text-muted-foreground border-border"}`}
              >
                Buy
              </button>
              <button
                type="button"
                onClick={() => setSide("SELL")}
                className={`h-9 rounded-lg text-xs font-semibold border transition-colors ${side === "SELL" ? "bg-bear text-white border-bear" : "bg-muted/40 text-muted-foreground border-border"}`}
              >
                Sell
              </button>
            </div>
          </div>
          <div className="space-y-1">
            <span className="text-[0.65rem] text-muted-foreground block">Shares</span>
            <input
              type="number"
              min={1}
              step={100}
              value={sharesInput}
              onChange={(e) => setSharesInput(e.target.value)}
              className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs tabular text-foreground"
            />
          </div>
          <div className="text-xs tabular text-muted-foreground">
            <div>Est. {side === "BUY" ? "Cost" : "Proceeds"}</div>
            <div className="font-semibold text-foreground">
              KES {((Number(sharesInput) || 0) * marketPrice * (side === "BUY" ? 1 + NSE_FEE_RATE : 1 - NSE_FEE_RATE)).toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </div>
          </div>
          <Button type="button" onClick={executeOrder} className="h-9 rounded-lg text-xs font-semibold">
            Submit Paper {side}
          </Button>
        </div>

        {orderMessage && (
          <p className="text-xs text-primary bg-primary/10 border border-primary/20 rounded-lg px-3 py-2">{orderMessage}</p>
        )}

        {/* Open Paper Positions */}
        {positionRows.length > 0 && (
          <div className="overflow-x-auto border-t border-border/60 pt-3">
            <table className="w-full text-xs tabular">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border/60">
                  <th className="py-1.5 pr-3">Symbol</th>
                  <th className="py-1.5 pr-3 text-right">Shares</th>
                  <th className="py-1.5 pr-3 text-right">Avg Cost</th>
                  <th className="py-1.5 pr-3 text-right">Live Px</th>
                  <th className="py-1.5 pr-3 text-right">Value</th>
                  <th className="py-1.5 text-right">Unrealized P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {positionRows.map((p) => (
                  <tr key={p.symbol} className="border-b border-border/40">
                    <td className="py-2 pr-3 font-semibold text-primary">{p.symbol}</td>
                    <td className="py-2 pr-3 text-right">{p.shares.toLocaleString()}</td>
                    <td className="py-2 pr-3 text-right">{p.avgCost.toFixed(2)}</td>
                    <td className="py-2 pr-3 text-right">{p.live.toFixed(2)}</td>
                    <td className="py-2 pr-3 text-right">{p.marketValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}</td>
                    <td className={`py-2 text-right font-semibold ${p.pnl >= 0 ? "text-bull" : "text-bear"}`}>
                      {p.pnl >= 0 ? "+" : ""}{p.pnl.toLocaleString(undefined, { maximumFractionDigits: 0 })} ({p.pnlPct >= 0 ? "+" : ""}{p.pnlPct.toFixed(2)}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Position Averaging-Down & Target P&L Calculator */}
      <div className="moomoo-panel p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">Position Averaging &amp; Target P&amp;L Calculator</h3>
        </div>
        <p className="text-xs text-muted-foreground">
          Simulate averaging down or adding a new NSE lot (with 2.1% brokerage/statutory fees) to see your new breakeven and target net return.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          <label className="space-y-1">
            <span className="text-[0.65rem] text-muted-foreground block">Current Shares</span>
            <input type="number" min={0} value={calcCurrentShares} onChange={(e) => setCalcCurrentShares(e.target.value)} className="h-8 w-full rounded-lg border border-border bg-background px-2 tabular" />
          </label>
          <label className="space-y-1">
            <span className="text-[0.65rem] text-muted-foreground block">Current Avg (KES)</span>
            <input type="number" step="0.05" min={0} value={calcCurrentAvg} onChange={(e) => setCalcCurrentAvg(e.target.value)} className="h-8 w-full rounded-lg border border-border bg-background px-2 tabular" />
          </label>
          <label className="space-y-1">
            <span className="text-[0.65rem] text-muted-foreground block">Add Shares</span>
            <input type="number" min={0} value={calcAddShares} onChange={(e) => setCalcAddShares(e.target.value)} className="h-8 w-full rounded-lg border border-border bg-background px-2 tabular" />
          </label>
          <label className="space-y-1">
            <span className="text-[0.65rem] text-muted-foreground block">Buy Price (KES)</span>
            <input type="number" step="0.05" min={0} value={calcAddPrice} onChange={(e) => setCalcAddPrice(e.target.value)} className="h-8 w-full rounded-lg border border-border bg-background px-2 tabular" />
          </label>
          <label className="space-y-1">
            <span className="text-[0.65rem] text-muted-foreground block">Target Exit (KES)</span>
            <input type="number" step="0.05" min={0} value={calcTargetPrice} onChange={(e) => setCalcTargetPrice(e.target.value)} className="h-8 w-full rounded-lg border border-border bg-background px-2 tabular" />
          </label>
        </div>
        <div className="grid grid-cols-3 gap-2.5 pt-2 text-xs tabular">
          <div className="p-2.5 rounded-xl bg-muted/40">
            <div className="text-[0.65rem] text-muted-foreground">New Avg Breakeven</div>
            <div className="font-bold text-foreground mt-0.5">KES {newAvgCost.toFixed(2)}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-muted/40">
            <div className="text-[0.65rem] text-muted-foreground">Total Shares / Cost</div>
            <div className="font-bold text-foreground mt-0.5">{combinedShares.toLocaleString()} · KES {combinedCost.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-muted/40">
            <div className="text-[0.65rem] text-muted-foreground">Net P&amp;L at Target</div>
            <div className={`font-bold mt-0.5 ${targetNetPnl >= 0 ? "text-bull" : "text-bear"}`}>
              {targetNetPnl >= 0 ? "+" : ""}KES {targetNetPnl.toLocaleString(undefined, { maximumFractionDigits: 0 })} ({targetNetPct >= 0 ? "+" : ""}{targetNetPct.toFixed(1)}%)
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
