import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { observedHistory } from "@/api/observedHistory";
import { priceWindow, type ChartPoint } from "@/lib/priceHistory";
import { readSwrCache, writeSwrCache } from "@/lib/swrCache";
export type { ChartPoint } from "@/lib/priceHistory";

const HISTORY_CACHE_MAX_AGE_MS = 24 * 60 * 60_000;

export function historyAllQueryKey(symbol: string) {
  return ["continua", "observed-price-history-all-v1", symbol.toUpperCase()] as const;
}

/**
 * Fetches the full daily observed history ('ALL') ONCE per symbol, persists it
 * in localStorage SWR cache for instant revisits, and slices purely in memory
 * when switching timeframes (1D / 1W / 1M / 3M / YTD / 1Y / ALL) — zero network
 * round-trips or loading flashes on timeframe change.
 */
export function useHistoricalCandles(symbol: string | undefined, timeframe: string) {
  const upper = symbol?.trim().toUpperCase();
  const isSupported = !!upper;
  const window = useMemo(() => priceWindow(timeframe), [timeframe]);

  const query = useQuery<ChartPoint[]>({
    queryKey: isSupported ? historyAllQueryKey(upper!) : ["continua", "observed-price-history-all-v1", ""],
    queryFn: async ({ signal }) => {
      const allPoints = await observedHistory(upper!, "ALL", signal);
      if (Array.isArray(allPoints) && allPoints.length > 0) {
        writeSwrCache(`hist:${upper}`, allPoints);
      }
      return allPoints;
    },
    initialData: () => (isSupported ? readSwrCache<ChartPoint[]>(`hist:${upper}`, HISTORY_CACHE_MAX_AGE_MS) : undefined),
    initialDataUpdatedAt: () => 0, // Trigger silent background refresh if stale while rendering immediately
    enabled: isSupported,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnMount: false,
    refetchInterval: 5 * 60_000,
    retry: 1,
  });

  const points = useMemo(() => {
    const all = query.data ?? [];
    if (!all.length) return [];
    if (timeframe === "ALL") return all;
    return all.filter((p) => p.date >= window.from && p.date <= window.to);
  }, [query.data, timeframe, window.from, window.to]);

  return {
    points,
    allPoints: query.data ?? [],
    isLoading: isSupported && !query.data && query.isPending,
    isSupported,
    isError: query.isError && !query.data?.length,
    refetch: query.refetch,
  };
}
