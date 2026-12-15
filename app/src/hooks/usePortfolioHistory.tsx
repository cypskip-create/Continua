import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { portfolioHistoryState } from "@/lib/portfolioHistoryState.js";
import { supabase } from "@/integrations/continua/browserClient";
import { useAuth } from "./useAuth";
import { priceWindow } from "@/lib/priceHistory";
import { recordedPortfolioHistory } from "@/lib/recordedPortfolioHistory.js";
import { historicalApi } from "@/api/historicalApi";
import { readSwrCache, writeSwrCache } from "@/lib/swrCache";
import {
  computeHoldingsPriceReplay,
  selectPortfolioSeries,
  type ReplayHolding,
  type DailyClosePoint,
} from "@/lib/holdingsPriceReplay";
import { useLiveQuotes } from "./useLiveQuotes";

export interface PortfolioHistoryPoint {
  date: string;
  timestamp: number;
  value: number;
  cost: number;
}

const PORTFOLIO_CACHE_MAX_AGE_MS = 24 * 60 * 60_000;

/**
 * Owner-scoped portfolio history hook.
 * Pre-loads the FULL historical range ('ALL') ONCE (1 batched request for all
 * holdings' daily closes + 1 recorded snapshots query), persists in local SWR
 * cache for instant initial render, and slices purely in memory via useMemo
 * whenever the user switches 1D / 1W / 1M / 3M / YTD / 1Y / ALL — 0ms switch,
 * zero re-fetching, zero loading flicker.
 */
export function usePortfolioHistory(
  holdings: ReplayHolding[],
  timeframe: string,
  enabled = true,
) {
  const { user } = useAuth();
  const range = useMemo(() => priceWindow(timeframe), [timeframe]);
  const allRange = useMemo(() => priceWindow("ALL"), []);

  const symbols = useMemo(
    () =>
      [...new Set(
        (holdings ?? [])
          .filter((h) => h && Number(h.shares) > 0 && typeof h.symbol === "string")
          .map((h) => h.symbol.trim().toUpperCase())
          .filter(Boolean),
      )].sort().slice(0, 25),
    [holdings],
  );
  const symbolsKey = symbols.join(",");
  const { quotes } = useLiveQuotes(symbols);

  // 1. Fetch ALL recorded portfolio snapshots ONCE per user, then slice in memory.
  const snapshotCacheKey = user?.id ? `pf-snaps:${user.id}` : "";
  const snapshotQuery = useQuery<PortfolioHistoryPoint[]>({
    queryKey: ["continua", "recorded-portfolio-history-all-v1", user?.id],
    enabled: enabled && !!user,
    staleTime: 2 * 60_000,
    gcTime: 15 * 60_000,
    retry: 1,
    initialData: () =>
      snapshotCacheKey ? readSwrCache<PortfolioHistoryPoint[]>(snapshotCacheKey, PORTFOLIO_CACHE_MAX_AGE_MS) : undefined,
    initialDataUpdatedAt: () => 0,
    queryFn: async ({ signal }) => {
      const result = await supabase.portfolioHistory(allRange, signal);
      if (result.error) throw result.error;
      if (!Array.isArray(result.data)) throw new Error("Invalid recorded-history response");
      const normalized = recordedPortfolioHistory(result.data, allRange) as PortfolioHistoryPoint[];
      if (snapshotCacheKey && normalized.length > 0) {
        writeSwrCache(snapshotCacheKey, normalized);
      }
      return normalized;
    },
  });

  // 2. Fetch ALL daily closes for every held symbol ONCE via batched endpoint
  //    (1 single HTTP request for all holdings), cached locally for instant open.
  const closesCacheKey = symbolsKey ? `pf-closes:${symbolsKey}` : "";
  const closesQuery = useQuery<Record<string, DailyClosePoint[]>>({
    queryKey: ["continua", "holdings-price-replay-all-v1", symbolsKey],
    enabled: enabled && symbols.length > 0,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
    initialData: () =>
      closesCacheKey
        ? readSwrCache<Record<string, DailyClosePoint[]>>(closesCacheKey, PORTFOLIO_CACHE_MAX_AGE_MS)
        : undefined,
    initialDataUpdatedAt: () => 0,
    queryFn: async ({ signal }) => {
      const mapRows = (rows: Array<{ date?: string; timestamp?: string; close?: number }>) => {
        const byDate = new Map<string, number>();
        for (const r of rows ?? []) {
          const d =
            typeof r?.date === "string"
              ? r.date.slice(0, 10)
              : typeof r?.timestamp === "string"
                ? r.timestamp.slice(0, 10)
                : "";
          const c = Number(r?.close);
          if (d && Number.isFinite(c) && c > 0) byDate.set(d, c);
        }
        return [...byDate.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, close]) => ({ date, close }));
      };

      // Primary path: single batched request for all holdings' full daily history
      try {
        const batch = await historicalApi.getClosesBatch(symbols, allRange, signal);
        if (batch && typeof batch === "object") {
          const out: Record<string, DailyClosePoint[]> = {};
          for (const sym of symbols) {
            out[sym] = mapRows(batch[sym] ?? []);
          }
          if (closesCacheKey && Object.values(out).some((arr) => arr.length > 0)) {
            writeSwrCache(closesCacheKey, out);
          }
          return out;
        }
      } catch {
        // Fallback to per-symbol fetches if edge/backend hasn't rolled out /batch yet
      }

      const entries = await Promise.all(
        symbols.map(async (sym) => {
          let clean: DailyClosePoint[] = [];
          try {
            const rows = await historicalApi.getCloses(sym, allRange, signal);
            clean = mapRows(rows ?? []);
          } catch {
            // Fall through to 1d candles
          }
          if (clean.length < 5) {
            try {
              const candles = await historicalApi.getCandles(sym, {
                interval: "1d",
                from: `${allRange.from}T00:00:00.000Z`,
                to: `${allRange.to}T23:59:59.999Z`,
                signal,
              });
              const merged = mapRows([...clean, ...(candles ?? [])]);
              clean = merged;
            } catch {
              // Live quote fallback in computeHoldingsPriceReplay handles any remaining gaps
            }
          }
          return [sym, clean] as const;
        }),
      );
      const out = Object.fromEntries(entries) as Record<string, DailyClosePoint[]>;
      if (closesCacheKey && Object.values(out).some((arr) => arr.length > 0)) {
        writeSwrCache(closesCacheKey, out);
      }
      return out;
    },
  });

  const liveQuoteMap = useMemo(() => {
    const map: Record<string, { price?: number | null; previousClose?: number | null }> = {};
    for (const q of Object.values(quotes ?? {})) {
      if (!q?.symbol) continue;
      const last = Number(q.lastPrice);
      const prev = Number(
        q.previousClose ??
          (Number.isFinite(last) && Number.isFinite(Number(q.change)) ? last - Number(q.change) : NaN),
      );
      map[q.symbol.toUpperCase()] = {
        price: Number.isFinite(last) && last > 0 ? last : null,
        previousClose: Number.isFinite(prev) && prev > 0 ? prev : null,
      };
    }
    return map;
  }, [quotes]);

  // Slice recorded snapshots to active timeframe purely in memory (0ms)
  const recordedPoints: PortfolioHistoryPoint[] = useMemo(() => {
    const all = snapshotQuery.data ?? [];
    if (!all.length) return [];
    if (timeframe === "ALL") return all;
    return all.filter((p) => p.date >= range.from && p.date <= range.to);
  }, [snapshotQuery.data, timeframe, range.from, range.to]);

  const recordedState = portfolioHistoryState({
    points: recordedPoints,
    error: snapshotQuery.error,
    pending: snapshotQuery.isPending && !snapshotQuery.data,
    enabled: enabled && !!user,
  });

  // Compute holdings valuation series for active timeframe purely in memory (0ms)
  const holdingsReplayPoints = useMemo(() => {
    if (!symbols.length) return [];
    return computeHoldingsPriceReplay(
      holdings,
      closesQuery.data ?? {},
      range,
      liveQuoteMap,
    );
  }, [holdings, symbols.length, closesQuery.data, range, liveQuoteMap]);

  const selection = useMemo(
    () =>
      selectPortfolioSeries({
        recordedPoints,
        holdingsReplayPoints,
        range,
        timeframe,
      }),
    [recordedPoints, holdingsReplayPoints, range, timeframe],
  );

  const basis = selection.basis;
  const points = selection.points;
  const useReplay = basis === "holdings_replay" && holdingsReplayPoints.length >= 2;

  const state = useReplay
    ? {
        kind: "series" as const,
        from: holdingsReplayPoints[0].date,
        to: holdingsReplayPoints[holdingsReplayPoints.length - 1].date,
        message: "",
        refreshError: false,
      }
    : recordedState;

  const isLoading =
    enabled &&
    !!user &&
    points.length === 0 &&
    ((snapshotQuery.isPending && !snapshotQuery.data) ||
      (symbols.length > 0 && closesQuery.isPending && !closesQuery.data));

  return {
    state,
    points,
    recordedPoints,
    holdingsReplayPoints,
    basis,
    isLoading,
    hasRealData: points.length >= 1,
    error: useReplay ? null : snapshotQuery.error,
    refetch: async () => {
      await Promise.all([snapshotQuery.refetch(), closesQuery.refetch()]);
    },
  };
}
