import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { portfolioHistoryState } from "@/lib/portfolioHistoryState.js";
import { supabase } from "@/integrations/continua/browserClient";
import { useAuth } from "./useAuth";
import { priceWindow } from "@/lib/priceHistory";
import { recordedPortfolioHistory } from "@/lib/recordedPortfolioHistory.js";
import { historicalApi } from "@/api/historicalApi";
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

function padRangeFrom(isoDate: string, days: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms - days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Owner-scoped portfolio history hook combining:
 * 1. Real historical NSE daily closes + live quotes for the user's current holdings
 *    (`/price-history/:symbol` with automatic fallback to `/historical/:symbol` 1d candles)
 *    so charts ALWAYS plot a continuous, up-to-date market valuation curve across every timeframe, AND
 * 2. Recorded daily portfolio snapshots (`public.portfolio_snapshots`), auto-synced on read.
 */
export function usePortfolioHistory(
  holdings: ReplayHolding[],
  timeframe: string,
  enabled = true,
) {
  const { user } = useAuth();
  const range = useMemo(() => priceWindow(timeframe), [timeframe]);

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
  const { quotes } = useLiveQuotes(symbols);

  // 1. Recorded portfolio snapshots (backend auto-syncs missing days + today on read)
  const snapshotQuery = useQuery({
    queryKey: ["continua", "recorded-portfolio-history", user?.id, range.from, range.to],
    enabled: enabled && !!user,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: 1,
    queryFn: async ({ signal }) => {
      const result = await supabase.portfolioHistory(range, signal);
      if (result.error) throw result.error;
      if (!Array.isArray(result.data)) throw new Error("Invalid recorded-history response");
      return recordedPortfolioHistory(result.data, range) as PortfolioHistoryPoint[];
    },
  });

  // 2. Real historical daily closes for the companies currently held in the portfolio.
  //    Reads `/price-history/:symbol` first and merges `/historical/:symbol` (1d candles)
  //    whenever close-only history is sparse so every stored NSE session is utilized.
  const paddedFrom = padRangeFrom(range.from, 45);
  const closesQuery = useQuery({
    queryKey: ["continua", "holdings-price-replay", symbols.join(","), paddedFrom, range.to],
    enabled: enabled && symbols.length > 0,
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    retry: 1,
    queryFn: async ({ signal }) => {
      const entries = await Promise.all(
        symbols.map(async (sym) => {
          const byDate = new Map<string, number>();
          try {
            const rows = await historicalApi.getCloses(sym, { from: paddedFrom, to: range.to }, signal);
            for (const r of rows ?? []) {
              const d = typeof r?.date === "string" ? r.date.slice(0, 10) : typeof r?.timestamp === "string" ? r.timestamp.slice(0, 10) : "";
              const c = Number(r?.close);
              if (d && Number.isFinite(c) && c > 0) byDate.set(d, c);
            }
          } catch {
            // Fall through to 1d candles endpoint below
          }
          // Supplement with canonical 1d candles if close-only endpoint had sparse coverage
          if (byDate.size < 5) {
            try {
              const candles = await historicalApi.getCandles(sym, {
                interval: "1d",
                from: `${paddedFrom}T00:00:00.000Z`,
                to: `${range.to}T23:59:59.999Z`,
                signal,
              });
              for (const b of candles ?? []) {
                const d = typeof b?.timestamp === "string" ? b.timestamp.slice(0, 10) : "";
                const c = Number(b?.close);
                if (d && Number.isFinite(c) && c > 0 && !byDate.has(d)) byDate.set(d, c);
              }
            } catch {
              // Live quote fallback in computeHoldingsPriceReplay handles any remaining gaps
            }
          }
          const clean: DailyClosePoint[] = [...byDate.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([date, close]) => ({ date, close }));
          return [sym, clean] as const;
        }),
      );
      return Object.fromEntries(entries) as Record<string, DailyClosePoint[]>;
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

  const recordedPoints: PortfolioHistoryPoint[] = useMemo(
    () => snapshotQuery.data ?? [],
    [snapshotQuery.data],
  );
  const recordedState = portfolioHistoryState({
    points: recordedPoints,
    error: snapshotQuery.error,
    pending: snapshotQuery.isPending,
    enabled: enabled && !!user,
  });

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
        message:
          timeframe === "1D"
            ? `Live session move · ${holdingsReplayPoints[0].date} to ${holdingsReplayPoints[holdingsReplayPoints.length - 1].date} (previous close to live quotes across your holdings).`
            : `Holdings market history · ${holdingsReplayPoints.length} sessions (${holdingsReplayPoints[0].date} to ${holdingsReplayPoints[holdingsReplayPoints.length - 1].date}) using real NSE closes & live quotes.`,
        refreshError: false,
      }
    : recordedState;

  const isLoading =
    enabled &&
    !!user &&
    points.length === 0 &&
    (snapshotQuery.isPending || (symbols.length > 0 && closesQuery.isPending));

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
