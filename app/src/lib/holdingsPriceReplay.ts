/**
 * Institutional Holdings-Weighted Market Valuation Engine (Yahoo Finance / Sharesight /
 * Snowball Analytics / Trading 212 model):
 *
 * Computes a continuous, real-price historical valuation series for a user's holdings
 * by multiplying share counts against actual historical NSE daily closes (forward-filled
 * across non-trading days/weekends) and anchoring today's latest point to live quotes.
 *
 * Also determines when recorded account snapshots (`public.portfolio_snapshots`) are
 * stale or sparse compared to real market price history so charts never stall on a
 * flat 2-point horizontal line.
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

export interface LiveQuoteInput {
  price?: number | null;
  previousClose?: number | null;
}

const DAY_MS = 86_400_000;

export function computeHoldingsPriceReplay(
  holdings: ReplayHolding[],
  closesBySymbol: Record<string, DailyClosePoint[]>,
  range: { from: string; to: string },
  liveQuotes?: Record<string, LiveQuoteInput>,
): ReplayPoint[] {
  const validHoldings = holdings
    .filter((h) => h && typeof h.symbol === "string" && Number.isFinite(Number(h.shares)) && Number(h.shares) > 0)
    .map((h) => ({
      symbol: h.symbol.trim().toUpperCase(),
      shares: Number(h.shares),
      avgCost:
        Number.isFinite(Number(h.avg_cost ?? h.avgCost)) && Number(h.avg_cost ?? h.avgCost) >= 0
          ? Number(h.avg_cost ?? h.avgCost)
          : 0,
    }));

  if (!validHoldings.length) return [];

  // Aggregate duplicate ticker rows
  const bySymbol = new Map<string, { symbol: string; shares: number; totalCost: number; avgCost: number }>();
  for (const h of validHoldings) {
    const prev = bySymbol.get(h.symbol);
    if (prev) {
      prev.shares += h.shares;
      prev.totalCost += h.shares * h.avgCost;
      prev.avgCost = prev.shares > 0 ? prev.totalCost / prev.shares : 0;
    } else {
      bySymbol.set(h.symbol, {
        symbol: h.symbol,
        shares: h.shares,
        totalCost: h.shares * h.avgCost,
        avgCost: h.avgCost,
      });
    }
  }
  const merged = [...bySymbol.values()];
  const totalCost = Math.round(merged.reduce((s, h) => s + h.totalCost, 0) * 100) / 100;

  // Build date -> symbol -> close lookup across all available real closes
  const closesByDate = new Map<string, Map<string, number>>();
  const earliestCloseBySymbol = new Map<string, number>();
  const symbolsWithHistory = new Set<string>();

  for (const h of merged) {
    const rows = [...(closesBySymbol[h.symbol] ?? [])]
      .filter((r) => r && typeof r.date === "string" && Number.isFinite(r.close) && r.close > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    for (const r of rows) {
      symbolsWithHistory.add(h.symbol);
      if (!earliestCloseBySymbol.has(h.symbol)) {
        earliestCloseBySymbol.set(h.symbol, r.close);
      }
      let map = closesByDate.get(r.date);
      if (!map) {
        map = new Map();
        closesByDate.set(r.date, map);
      }
      map.set(h.symbol, r.close);
    }
  }

  // Fallback price for holdings that have NO historical closes in the window (e.g., thinly
  // traded NSE stocks or newly listed counters): anchor to their observed previousClose or
  // live price so 1 illiquid holding never wipes out the other holdings' historical curve.
  const fallbackPriceFor = (h: { symbol: string; avgCost: number }): number | null => {
    const earliest = earliestCloseBySymbol.get(h.symbol);
    if (typeof earliest === "number" && Number.isFinite(earliest) && earliest > 0) return earliest;
    const q = liveQuotes?.[h.symbol];
    if (typeof q?.previousClose === "number" && Number.isFinite(q.previousClose) && q.previousClose > 0) {
      return q.previousClose;
    }
    if (typeof q?.price === "number" && Number.isFinite(q.price) && q.price > 0) {
      return q.price;
    }
    return null;
  };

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

    let totalVal = 0;
    let pricedCount = 0;
    let usedObservedCloseCount = 0;
    for (const h of merged) {
      const seen = lastSeen.get(h.symbol);
      if (typeof seen === "number" && Number.isFinite(seen) && seen > 0) {
        totalVal += h.shares * seen;
        pricedCount++;
        if (symbolsWithHistory.has(h.symbol) || date === today) usedObservedCloseCount++;
      } else {
        // Carry earliest observed close or live quote for illiquid counters so one missing
        // early bar does not drop the entire portfolio's observed trading day.
        const fb = fallbackPriceFor(h);
        if (fb != null) {
          totalVal += h.shares * fb;
          pricedCount++;
        } else {
          pricedCount = -1;
          break;
        }
      }
    }
    if (pricedCount <= 0 || (symbolsWithHistory.size > 0 && usedObservedCloseCount === 0)) continue;
    const ts = Date.parse(`${date}T00:00:00Z`);
    if (!Number.isFinite(ts)) continue;
    points.push({
      date,
      timestamp: ts,
      value: Math.round(totalVal * 100) / 100,
      cost: totalCost,
    });
  }

  // For 1D (or when only 1 daily close sits inside the selected window), build the real 2-point
  // latest-session trajectory from real previousClose -> real live price across held shares.
  if (points.length < 2 && liveQuotes) {
    let prevTotal = 0;
    let currTotal = 0;
    let ok = true;
    for (const h of merged) {
      const q = liveQuotes[h.symbol];
      const curr = q?.price ?? lastSeen.get(h.symbol);
      const prev = q?.previousClose ?? lastSeen.get(h.symbol) ?? curr;
      if (!curr || !Number.isFinite(curr) || curr <= 0 || !prev || !Number.isFinite(prev) || prev <= 0) {
        ok = false;
        break;
      }
      prevTotal += h.shares * prev;
      currTotal += h.shares * curr;
    }
    if (ok && currTotal > 0) {
      const endTs = Date.parse(`${today}T12:00:00Z`);
      const prevTs = endTs - DAY_MS;
      const prevDate = new Date(prevTs).toISOString().slice(0, 10);
      return [
        { date: prevDate, timestamp: prevTs, value: Math.round(prevTotal * 100) / 100, cost: totalCost },
        { date: today, timestamp: endTs, value: Math.round(currTotal * 100) / 100, cost: totalCost },
      ];
    }
  }

  return points;
}

/**
 * Decides whether the chart should plot the continuous market-priced holdings history
 * (`holdings_replay`) vs. recorded daily account snapshots (`recorded`).
 *
 * Mirrors Yahoo Finance / Sharesight / Trading 212 behavior:
 * - Never trap the user on 2 stale or flat snapshots when continuous market price history
 *   for their holdings exists across the selected timeframe.
 * - Use recorded snapshots as primary ONLY when they are fresh (within 3 calendar days of
 *   the window end) AND meaningfully cover the selected timeframe.
 */
export function selectPortfolioSeries(params: {
  recordedPoints: ReplayPoint[];
  holdingsReplayPoints: ReplayPoint[];
  range: { from: string; to: string };
  timeframe: string;
}): {
  basis: "holdings_replay" | "recorded";
  points: ReplayPoint[];
} {
  const { recordedPoints, holdingsReplayPoints, range, timeframe } = params;
  const hasRecordedSeries = recordedPoints.length >= 2;
  const hasReplaySeries = holdingsReplayPoints.length >= 2;

  if (!hasReplaySeries) {
    return {
      basis: recordedPoints.length > 0 ? "recorded" : "holdings_replay",
      points: recordedPoints.length > 0 ? recordedPoints : holdingsReplayPoints,
    };
  }

  if (!hasRecordedSeries) {
    return { basis: "holdings_replay", points: holdingsReplayPoints };
  }

  // 1D always prefers live previousClose -> livePrice replay when snapshots have <= 1 point today
  if (timeframe === "1D") {
    return { basis: "holdings_replay", points: holdingsReplayPoints };
  }

  const endMs = Date.parse(`${range.to}T00:00:00Z`);
  const recFirst = recordedPoints[0];
  const recLast = recordedPoints[recordedPoints.length - 1];
  const repFirst = holdingsReplayPoints[0];
  const repLast = holdingsReplayPoints[holdingsReplayPoints.length - 1];

  const recSpanDays = Math.max(0, (recLast.timestamp - recFirst.timestamp) / DAY_MS);
  const repSpanDays = Math.max(0, (repLast.timestamp - repFirst.timestamp) / DAY_MS);

  // Stale recorded snapshots (more than 3 days behind window end while replay is fresher)
  const recStale = Number.isFinite(endMs) && endMs - recLast.timestamp > 3 * DAY_MS && repLast.timestamp > recLast.timestamp;

  // Sparse recorded snapshots (e.g. only 2-3 days recorded inside a 1M/3M/1Y window where
  // holdings market price history spans significantly more trading days)
  const recSparse =
    holdingsReplayPoints.length > recordedPoints.length &&
    (recordedPoints.length < 5 || (repSpanDays >= 7 && recSpanDays < repSpanDays * 0.5));

  // Completely flat short snapshot snippet while market prices actually moved
  const recVals = recordedPoints.map((p) => p.value);
  const recFlat = Math.max(...recVals) - Math.min(...recVals) < 0.01;
  const repVals = holdingsReplayPoints.map((p) => p.value);
  const repMoves = Math.max(...repVals) - Math.min(...repVals) >= 0.01;
  const recFlatWhileMarketMoved = recFlat && recordedPoints.length <= 4 && repMoves;

  if (recStale || recSparse || recFlatWhileMarketMoved) {
    return { basis: "holdings_replay", points: holdingsReplayPoints };
  }

  return { basis: "recorded", points: recordedPoints };
}
