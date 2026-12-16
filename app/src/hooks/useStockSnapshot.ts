import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { companiesApi, type StockSnapshot } from "@/api/companiesApi";
import { normalizePriceHistory } from "@/lib/priceHistory";
import { historyAllQueryKey } from "@/hooks/useHistoricalCandles";
import { financialHistoryWindow } from "@/lib/financialHistoryWindow";
import { writeQuoteSnapshot } from "@/lib/quoteSnapshotCache";
import { readSwrCache, readSwrCacheEntry, writeSwrCache } from "@/lib/swrCache";

const SNAPSHOT_SWR_MAX_AGE_MS = 24 * 60 * 60_000;
const prefetchedAt = new Map<string, number>();

export function stockSnapshotQueryKey(symbol: string, exchange = "NSE") {
  return ["continua", "stock-snapshot-v1", exchange, symbol.toUpperCase()] as const;
}

/**
 * Hydrates all Stock Detail React Query caches from a single StockSnapshot
 * payload so Chart, Quote Matrix, Fundamentals (Cash Flow, Assets, Liabilities,
 * Balance Sheet, Income Statement), C-Score, Valuation, Dividends, and Corporate
 * Actions render simultaneously with zero waterfall delay.
 */
export function hydrateStockSnapshot(
  queryClient: QueryClient,
  symbol: string,
  snapshot: StockSnapshot,
  exchange = "NSE",
) {
  const sym = symbol.toUpperCase();
  if (snapshot.quote) {
    queryClient.setQueryData(["continua", "quotes", exchange, sym], [snapshot.quote]);
    writeQuoteSnapshot(exchange, [snapshot.quote]);
  }
  if (snapshot.profile) {
    queryClient.setQueryData(["continua", "company", sym], snapshot.profile);
  }
  if (Array.isArray(snapshot.history) && snapshot.history.length > 0) {
    const normalized = normalizePriceHistory([], snapshot.history, "ALL");
    if (normalized.length > 0) {
      const existing = queryClient.getQueryData<ReturnType<typeof normalizePriceHistory>>(historyAllQueryKey(sym));
      // Only overwrite if snapshot has at least as many points or cache is empty
      if (!existing || normalized.length >= existing.length) {
        queryClient.setQueryData(historyAllQueryKey(sym), normalized);
        writeSwrCache(`hist:${sym}`, normalized);
      }
    }
  }
  if (snapshot.statistics) {
    queryClient.setQueryData(["continua", "market-statistics-v1", sym], snapshot.statistics);
  }
  if (snapshot.research) {
    queryClient.setQueryData(["continua", "research-c-score-v2", sym], snapshot.research);
  }
  if (Array.isArray(snapshot.financials?.annual)) {
    const { queryKey } = financialHistoryWindow(sym, "annual", 20);
    queryClient.setQueryData(queryKey, snapshot.financials.annual);
  }
  if (Array.isArray(snapshot.financials?.quarterly)) {
    const { queryKey } = financialHistoryWindow(sym, "quarterly", 50);
    queryClient.setQueryData(queryKey, snapshot.financials.quarterly);
  }
  if (Array.isArray(snapshot.dividends)) {
    queryClient.setQueryData(["continua", "dividends", sym], snapshot.dividends);
  }
  if (Array.isArray(snapshot.corporateActions)) {
    queryClient.setQueryData(["continua", "corporate-actions", sym], snapshot.corporateActions);
  }
  if (Array.isArray(snapshot.ownership)) {
    queryClient.setQueryData(["continua", "ownership", sym], snapshot.ownership);
  }
  if (snapshot.valuation) {
    queryClient.setQueryData(["continua", "valuation-rating-v3", exchange, sym], snapshot.valuation);
  }
}

/**
 * Moomoo-style intent prefetcher: call on pointerenter / touchstart on any stock
 * row (Home Quick Watch, Portfolio Holdings, Markets list) so by the time the
 * user finishes tapping, chart + fundamentals + financials are already warm.
 */
export function prefetchStockSnapshot(queryClient: QueryClient, symbol: string | undefined, exchange = "NSE") {
  const sym = symbol?.trim().toUpperCase();
  if (!sym) return;
  const cacheKey = `${exchange}:${sym}`;
  const last = prefetchedAt.get(cacheKey) ?? 0;
  if (Date.now() - last < 60_000) return;
  prefetchedAt.set(cacheKey, Date.now());

  const cached = readSwrCache<StockSnapshot>(`snap:${exchange}:${sym}`, SNAPSHOT_SWR_MAX_AGE_MS);
  if (cached) {
    hydrateStockSnapshot(queryClient, sym, cached, exchange);
  }

  void queryClient
    .prefetchQuery({
      queryKey: stockSnapshotQueryKey(sym, exchange),
      staleTime: 60_000,
      queryFn: async ({ signal }) => {
        const snap = await companiesApi.getSnapshot(sym, exchange, signal);
        writeSwrCache(`snap:${exchange}:${sym}`, snap);
        hydrateStockSnapshot(queryClient, sym, snap, exchange);
        return snap;
      },
    })
    .catch(() => {
      // Non-fatal prefetch failure
    });
}

/**
 * Single-call Stock Detail bootstrap hook. Synchronously hydrates cached
 * snapshot data on first render (0ms warm open) and silently refreshes the
 * full bundle in one parallel HTTP request.
 */
export function useStockSnapshot(symbol: string | undefined, exchange = "NSE") {
  const sym = symbol?.trim().toUpperCase();
  const queryClient = useQueryClient();

  const cachedEntry = useMemo(() => {
    if (!sym) return undefined;
    const entry = readSwrCacheEntry<StockSnapshot>(`snap:${exchange}:${sym}`, SNAPSHOT_SWR_MAX_AGE_MS);
    if (entry?.data) {
      // Hydrate sibling query caches synchronously BEFORE sibling hooks subscribe,
      // preventing redundant parallel fetches on warm StockDetail opens.
      hydrateStockSnapshot(queryClient, sym, entry.data, exchange);
    }
    return entry;
  }, [queryClient, sym, exchange]);

  const query = useQuery<StockSnapshot>({
    queryKey: sym ? stockSnapshotQueryKey(sym, exchange) : ["continua", "stock-snapshot-v1", exchange, ""],
    enabled: !!sym,
    staleTime: 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
    initialData: cachedEntry?.data,
    initialDataUpdatedAt: cachedEntry?.savedAt,
    queryFn: async ({ signal }) => {
      const snap = await companiesApi.getSnapshot(sym!, exchange, signal);
      writeSwrCache(`snap:${exchange}:${sym}`, snap);
      hydrateStockSnapshot(queryClient, sym!, snap, exchange);
      return snap;
    },
  });

  useEffect(() => {
    if (sym && query.data) {
      hydrateStockSnapshot(queryClient, sym, query.data, exchange);
    }
  }, [queryClient, sym, exchange, query.data]);

  return query;
}
