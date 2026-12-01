/**
 * Computes a real-price historical valuation series for a user's current holdings
 * using actual recorded NSE daily closes (and optionally today's live quotes).
 * Never invents prices — only uses observed closes/quotes for held companies.
 */
export interface ReplayHolding {
  symbol: string;
  shares: number;
  avg_cost?: number | null;
  avgCost?: number | null;
}

export interface DailyClosePoint {
  date: string;
  close: number;
}

export interface ReplayPoint {
  date: string;
  timestamp: number;
  value: number;
  cost: number;
}

export function computeHoldingsPriceReplay(
  holdings: ReplayHolding[],
  closesBySymbol: Record<string, DailyClosePoint[]>,
  range: { from: string; to: string },
  liveQuotes?: Record<string, { price?: number | null; previousClose?: number | null }>,
): ReplayPoint[] {
  const validHoldings = holdings
    .filter((h) => h && typeof h.symbol === "string" && Number.isFinite(Number(h.shares)) && Number(h.shares) > 0)
    .map((h) => ({
      symbol: h.symbol.trim().toUpperCase(),
      shares: Number(h.shares),
      avgCost: Number.isFinite(Number(h.avg_cost ?? h.avgCost)) && Number(h.avg_cost ?? h.avgCost) >= 0
        ? Number(h.avg_cost ?? h.avgCost)
        : 0,
    }));

  if (!validHoldings.length) return [];

  // Aggregate duplicate ticker rows
  const bySymbol = new Map<string, { symbol: string; shares: number; totalCost: number }>();
  for (const h of validHoldings) {
    const prev = bySymbol.get(h.symbol);
    if (prev) {
      prev.shares += h.shares;
      prev.totalCost += h.shares * h.avgCost;
    } else {
      bySymbol.set(h.symbol, { symbol: h.symbol, shares: h.shares, totalCost: h.shares * h.avgCost });
    }
  }
  const merged = [...bySymbol.values()];
  const totalCost = Math.round(merged.reduce((s, h) => s + h.totalCost, 0) * 100) / 100;

  // Build date -> symbol -> close lookup across all available real closes
  const closesByDate = new Map<string, Map<string, number>>();
  const symbolsWithHistory = new Set<string>();
  for (const h of merged) {
    const rows = closesBySymbol[h.symbol] ?? [];
    for (const r of rows) {
      if (!r || typeof r.date !== "string" || !Number.isFinite(r.close) || r.close <= 0) continue;
      symbolsWithHistory.add(h.symbol);
      let map = closesByDate.get(r.date);
      if (!map) {
        map = new Map();
        closesByDate.set(r.date, map);
      }
      map.set(h.symbol, r.close);
    }
  }

  const today = range.to;
  const allDates = [...new Set([...closesByDate.keys(), today])].sort();
  const lastSeen = new Map<string, number>();
  const points: ReplayPoint[] = [];

  for (const date of allDates) {
    if (date > range.to) break;
    const dayMap = closesByDate.get(date);
    if (dayMap) {
      for (const [sym, close] of dayMap.entries()) {
        lastSeen.set(sym, close);
      }
    }
    if (date === today && liveQuotes) {
      for (const h of merged) {
        const livePx = liveQuotes[h.symbol]?.price;
        if (typeof livePx === "number" && Number.isFinite(livePx) && livePx > 0) {
          lastSeen.set(h.symbol, livePx);
        }
      }
    }
    if (date < range.from) continue;

    // Require every holding that has any historical close to be priced on/before this date
    const required = symbolsWithHistory.size > 0 ? merged.filter((h) => symbolsWithHistory.has(h.symbol)) : merged;
    let totalVal = 0;
    let pricedCount = 0;
    for (const h of merged) {
      const px = lastSeen.get(h.symbol);
      if (typeof px === "number" && Number.isFinite(px) && px > 0) {
        totalVal += h.shares * px;
        pricedCount++;
      } else if (required.includes(h)) {
        pricedCount = -1;
        break;
      }
    }
    if (pricedCount <= 0) continue;
    const ts = Date.parse(`${date}T00:00:00Z`);
    if (!Number.isFinite(ts)) continue;
    points.push({
      date,
      timestamp: ts,
      value: Math.round(totalVal * 100) / 100,
      cost: totalCost,
    });
  }

  // For 1D (or when only 1 daily close sits inside range), synthesize the real 2-point
  // session trajectory from real previousClose -> real live price if available.
  if (points.length < 2 && liveQuotes) {
    let prevTotal = 0;
    let currTotal = 0;
    let ok = true;
    for (const h of merged) {
      const q = liveQuotes[h.symbol];
      const curr = q?.price;
      const prev = q?.previousClose ?? lastSeen.get(h.symbol);
      if (!curr || !Number.isFinite(curr) || curr <= 0 || !prev || !Number.isFinite(prev) || prev <= 0) {
        ok = false;
        break;
      }
      prevTotal += h.shares * prev;
      currTotal += h.shares * curr;
    }
    if (ok && currTotal > 0) {
      const endTs = Date.parse(`${today}T12:00:00Z`);
      const prevTs = endTs - 86_400_000;
      const prevDate = new Date(prevTs).toISOString().slice(0, 10);
      return [
        { date: prevDate, timestamp: prevTs, value: Math.round(prevTotal * 100) / 100, cost: totalCost },
        { date: today, timestamp: endTs, value: Math.round(currTotal * 100) / 100, cost: totalCost },
      ];
    }
  }

  return points;
}
