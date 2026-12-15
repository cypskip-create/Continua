import { pricesRepository } from "../../storage/repositories/pricesRepository.js";
import { securitiesRepository } from "../../storage/repositories/securitiesRepository.js";
import { cache, CacheKeys } from "../../storage/cache.js";
import { checkQuoteFreshness } from "../../monitoring/dataQuality.js";
import { isMarketOpen } from "../../config/tradingCalendar.js";
import { env } from "../../config/index.js";
import { getAdapter } from "../../adapters/registry.js";
import { runPriceIngestion } from "../../ingestion/pipelines/priceIngestionPipeline.js";
import { logger } from "../../monitoring/logger.js";

const STALE_OPEN_MS = 10 * 60_000;       // 10 min while NSE is open
const STALE_CLOSED_MS = 18 * 60 * 60_000; // 18h outside market hours (catches multi-day freeze)
const REFRESH_COOLDOWN_MS = 90_000;
const refreshCooldownBySymbol = new Map();
let activeRefreshJob = null;

function isQuoteStaleForRefresh(quote, exchange) {
    if (!quote?.timestamp) return true;
    const ageMs = Date.now() - Date.parse(quote.timestamp);
    if (!Number.isFinite(ageMs)) return true;
    return isMarketOpen(exchange) ? ageMs > STALE_OPEN_MS : ageMs > STALE_CLOSED_MS;
}

/** Coalesced, cooldown-guarded on-demand refresh for stale quotes (essential on
 *  Render free tier where instances sleep between visits and can miss scheduled
 *  market-hours polls). Never runs in mock/test mode. */
async function triggerStaleRefresh(exchange, staleSymbols, awaitBudgetMs = 0) {
    if (env.ADAPTER_MODE !== "live" || env.NODE_ENV === "test") return false;
    const now = Date.now();
    const due = staleSymbols
        .map((s) => s.toUpperCase())
        .filter((s) => now - (refreshCooldownBySymbol.get(s) ?? 0) >= REFRESH_COOLDOWN_MS)
        .slice(0, 25);
    if (!due.length && !activeRefreshJob) return false;
    if (!activeRefreshJob && due.length) {
        for (const s of due) refreshCooldownBySymbol.set(s, now);
        activeRefreshJob = (async () => {
            try {
                const adapter = getAdapter(exchange);
                await runPriceIngestion(adapter, due);
                return true;
            }
            catch (err) {
                logger.warn({ exchange, count: due.length, err: err instanceof Error ? err.message : err }, "On-demand stale quote refresh failed");
                return false;
            }
            finally {
                activeRefreshJob = null;
            }
        })();
    }
    if (awaitBudgetMs > 0 && activeRefreshJob) {
        const result = await Promise.race([
            activeRefreshJob,
            new Promise((resolve) => setTimeout(() => resolve(false), awaitBudgetMs)),
        ]);
        return Boolean(result);
    }
    return false;
}

/** Runs the freshness check on every quote actually handed to a caller —
 *  including cache hits, since staleness is about wall-clock distance from
 *  the quote's own event_timestamp, not about when it entered the cache.
 *  This is what would surface a stalled price worker: quotes keep getting
 *  served, but checkQuoteFreshness starts logging warnings for all of them. */
function withFreshnessCheck(quote) {
    if (quote)
        checkQuoteFreshness(quote);
    return quote;
}
export const quoteService = {
    async getQuote(exchange, symbol) {
        let quote = await cache.getOrSet(CacheKeys.quote(exchange, symbol), 5_000, async () => {
            const security = await securitiesRepository.getBySymbol(exchange, symbol);
            if (!security)
                return null;
            return pricesRepository.getQuote(security.id);
        });
        if (quote && isQuoteStaleForRefresh(quote, exchange)) {
            const ageMs = Date.now() - Date.parse(quote.timestamp ?? "");
            const refreshed = await triggerStaleRefresh(exchange, [symbol], ageMs > STALE_CLOSED_MS ? 4_000 : 0);
            if (refreshed) {
                const security = await securitiesRepository.getBySymbol(exchange, symbol);
                if (security) quote = await pricesRepository.getQuote(security.id) ?? quote;
            }
        }
        return withFreshnessCheck(quote);
    },
    async getQuotesBatch(exchange, symbols) {
        // This is already two efficient batched queries. Do not put a second,
        // symbol-set-specific cache in front of live_quotes: there are countless
        // possible symbol combinations to invalidate after each tick, and the
        // old five-second cache made a successful refresh look delayed.
        const securities = await securitiesRepository.getBySymbols(exchange, symbols);
        let quotes = await pricesRepository.getQuotesBatch(securities.map((s) => s.id));
        const stale = quotes.filter((q) => isQuoteStaleForRefresh(q, exchange));
        if (stale.length > 0) {
            const oldestAgeMs = Math.max(...stale.map((q) => Date.now() - Date.parse(q.timestamp ?? "")).filter(Number.isFinite), 0);
            const refreshed = await triggerStaleRefresh(
                exchange,
                stale.map((q) => q.symbol),
                oldestAgeMs > STALE_CLOSED_MS ? 4_500 : 0,
            );
            if (refreshed) {
                quotes = await pricesRepository.getQuotesBatch(securities.map((s) => s.id));
            }
        }
        quotes.forEach(checkQuoteFreshness);
        return quotes;
    },
};
