import { pricesRepository } from "../../storage/repositories/pricesRepository.js";
import { securitiesRepository } from "../../storage/repositories/securitiesRepository.js";
import { query } from "../../storage/db.js";
import { cache, CacheKeys } from "../../storage/cache.js";
import { checkQuoteFreshness } from "../../monitoring/dataQuality.js";
import { isMarketOpen } from "../../config/tradingCalendar.js";
import { env } from "../../config/index.js";
import { getAdapter } from "../../adapters/registry.js";
import { runPriceIngestion } from "../../ingestion/pipelines/priceIngestionPipeline.js";
import { logger } from "../../monitoring/logger.js";

const STALE_OPEN_MS = 10 * 60_000;        // 10 min while NSE is open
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
        .slice(0, 80);
    if (!due.length && !activeRefreshJob) return false;
    if (!activeRefreshJob && due.length) {
        for (const s of due) refreshCooldownBySymbol.set(s, now);
        activeRefreshJob = (async () => {
            try {
                const adapter = getAdapter(exchange);
                await runPriceIngestion(adapter, due);
                await Promise.all(due.map((s) => cache.del(CacheKeys.quote(exchange, s)).catch(() => {})));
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

/** When live_quotes is still severely stale (>18h) — e.g. if Render's egress IP
 *  was temporarily rate-limited by an upstream feed — reconcile against newer
 *  recorded daily closes (`observed_daily_closes` / `candles`) so prices and
 *  latest-session Day Change never stay frozen weeks behind actual recorded closes.
 *  Strictly uses recorded market closes; never fabricates prices. */
async function overlayFresherRecordedCloses(quotes) {
    if (env.NODE_ENV === "test" || !quotes.length) return quotes;
    const severelyStale = quotes.filter((q) => {
        const ts = Date.parse(q?.timestamp ?? "");
        return !Number.isFinite(ts) || Date.now() - ts > STALE_CLOSED_MS;
    });
    if (!severelyStale.length) return quotes;
    const securityIds = severelyStale.map((q) => q.securityId);
    try {
        const [candleRes, observedRes, publishedRes] = await Promise.all([
            query(
                `SELECT security_id AS "securityId", to_char((bar_time AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS date, close::double precision AS close
                 FROM market.candles
                 WHERE security_id = ANY($1) AND interval = '1d' AND close > 0
                   AND bar_time >= now() - interval '60 days'
                 ORDER BY security_id, bar_time DESC`,
                [securityIds],
            ).catch(() => ({ rows: [] })),
            query(
                `SELECT security_id AS "securityId", to_char(observed_date, 'YYYY-MM-DD') AS date, close::double precision AS close
                 FROM market.observed_daily_closes
                 WHERE security_id = ANY($1) AND close > 0
                   AND observed_date >= (CURRENT_DATE - interval '60 days')::date
                 ORDER BY security_id, observed_date DESC`,
                [securityIds],
            ).catch(() => ({ rows: [] })),
            query(
                `WITH latest AS (
                    SELECT p.security_id, p.payload, e.extracted_at, e.id
                    FROM scraping.processed_research p
                    JOIN scraping.extractions e ON e.id = p.extraction_id
                    JOIN scraping.raw_artifacts a ON a.id = e.artifact_id
                    JOIN scraping.sources s ON s.id = a.source_id
                    WHERE p.security_id = ANY($1)
                      AND p.processor_version = 'collected-research-v1'
                      AND p.destination = 'history'
                      AND p.status = 'publisher_observation'
                      AND s.enabled AND s.redistribution_allowed = true
                )
                SELECT DISTINCT ON (l.security_id, r.date)
                    l.security_id AS "securityId",
                    r.date AS date,
                    r.close::double precision AS close
                FROM latest l
                CROSS JOIN LATERAL jsonb_to_recordset(l.payload->'history') AS r(date text, close numeric)
                WHERE r.close > 0 AND r.date::date <= CURRENT_DATE
                  AND r.date::date >= (CURRENT_DATE - interval '60 days')::date
                ORDER BY l.security_id, r.date DESC, l.extracted_at DESC, l.id DESC`,
                [securityIds],
            ).catch(() => ({ rows: [] })),
        ]);
        const bySecDate = new Map();
        for (const row of [...publishedRes.rows, ...observedRes.rows, ...candleRes.rows]) {
            if (!row?.securityId || !row?.date || !Number.isFinite(Number(row.close))) continue;
            let dateMap = bySecDate.get(row.securityId);
            if (!dateMap) {
                dateMap = new Map();
                bySecDate.set(row.securityId, dateMap);
            }
            if (!dateMap.has(row.date)) dateMap.set(row.date, Number(row.close));
        }
        return quotes.map((q) => {
            const dateMap = bySecDate.get(q.securityId);
            if (!dateMap || !dateMap.size) return q;
            const ordered = [...dateMap.entries()].sort(([a], [b]) => b.localeCompare(a));
            const [latestDate, lastPrice] = ordered[0];
            const prevEntry = ordered[1];
            const latestIso = `${latestDate}T12:00:00.000Z`;
            const quoteMs = Date.parse(q.timestamp ?? "");
            if (Number.isFinite(quoteMs) && Date.parse(latestIso) <= quoteMs + 12 * 3600_000) return q;
            const previousClose = prevEntry ? prevEntry[1] : lastPrice;
            const change = Math.round((lastPrice - previousClose) * 100) / 100;
            const changePercent = previousClose > 0 ? Math.round(((lastPrice - previousClose) / previousClose) * 10000) / 100 : 0;
            return {
                ...q,
                lastPrice,
                previousClose,
                change,
                changePercent,
                timestamp: latestIso,
                source: "eod",
            };
        });
    }
    catch {
        return quotes;
    }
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
            const refreshed = await triggerStaleRefresh(exchange, [symbol], ageMs > STALE_CLOSED_MS ? 7_500 : 0);
            if (refreshed) {
                const security = await securitiesRepository.getBySymbol(exchange, symbol);
                if (security) quote = await pricesRepository.getQuote(security.id) ?? quote;
            }
            if (quote && isQuoteStaleForRefresh(quote, exchange)) {
                [quote] = await overlayFresherRecordedCloses([quote]);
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
                oldestAgeMs > STALE_CLOSED_MS ? 7_500 : 0,
            );
            if (refreshed) {
                quotes = await pricesRepository.getQuotesBatch(securities.map((s) => s.id));
            }
            quotes = await overlayFresherRecordedCloses(quotes);
        }
        quotes.forEach(checkQuoteFreshness);
        return quotes;
    },
};
