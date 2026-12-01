import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { portfolioHistoryState } from "@/lib/portfolioHistoryState.js";
import { supabase } from "@/integrations/continua/browserClient";
import { useAuth } from "./useAuth";
import { priceWindow } from "@/lib/priceHistory";
import { recordedPortfolioHistory } from "@/lib/recordedPortfolioHistory.js";
import { historicalApi } from "@/api/historicalApi";
import { computeHoldingsPriceReplay, type ReplayHolding, type DailyClosePoint } from "@/lib/holdingsPriceReplay";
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
 * 1. Recorded daily portfolio snapshots (`public.portfolio_snapshots`), AND
 * 2. Real historical NSE price performance of the user's current holdings
 *    (`GET /price-history/:symbol`) so charts plot immediately on Day 1 and
 *    support direct comparison against the past prices of held companies.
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
      )].sort().slice(0, 20),
    [holdings],
  );
  const { quotes } = useLiveQuotes(symbols);

  // 1. Recorded portfolio snapshots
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

  // 2. Real historical daily closes for the companies currently held in the portfolio
  const paddedFrom = padRangeFrom(range.from, 21);
  const closesQuery = useQuery({
    queryKey: ["continua", "holdings-price-replay", symbols.join(","), paddedFrom, range.to],
    enabled: enabled && symbols.length > 0,
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    retry: 1,
    queryFn: async ({ signal }) => {
      const entries = await Promise.all(
        symbols.map(async (sym) => {
          try {
            const rows = await historicalApi.getCloses(sym, { from: paddedFrom, to: range.to }, signal);
            const clean: DailyClosePoint[] = (rows ?? [])
              .filter((r) => r && typeof r.date === "string" && Number.isFinite(Number(r.close)) && Number(r.close) > 0)
              .map((r) => ({ date: r.date.slice(0, 10), close: Number(r.close) }));
            return [sym, clean] as const;
          } catch {
            return [sym, [] as DailyClosePoint[]] as const;
          }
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
      const prev = Number(q.previousClose ?? (Number.isFinite(last) && Number.isFinite(Number(q.change)) ? last - Number(q.change) : NaN));
      map[q.symbol.toUpperCase()] = {
        price: Number.isFinite(last) && last > 0 ? last : null,
        previousClose: Number.isFinite(prev) && prev > 0 ? prev : null,
      };
    }
    return map;
  }, [quotes]);

  const recordedPoints: PortfolioHistoryPoint[] = snapshotQuery.data ?? [];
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

  const useRecorded = recordedState.kind === "series" && recordedPoints.length >= 2;
  const useReplay = !useRecorded && holdingsReplayPoints.length >= 2;

  const points: PortfolioHistoryPoint[] = useRecorded
    ? recordedPoints
    : useReplay
      ? holdingsReplayPoints
      : recordedPoints.length > 0
        ? recordedPoints
        : holdingsReplayPoints;

  const basis: "recorded" | "holdings_replay" = useReplay ? "holdings_replay" : "recorded";

  const state = useReplay
    ? {
        kind: "series" as const,
        from: holdingsReplayPoints[0].date,
        to: holdingsReplayPoints[holdingsReplayPoints.length - 1].date,
        message: `Holdings price history · ${holdingsReplayPoints[0].date} to ${holdingsReplayPoints[holdingsReplayPoints.length - 1].date} (real NSE closes of your current holdings; daily snapshots record automatically).`,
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
