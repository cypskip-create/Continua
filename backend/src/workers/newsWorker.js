/**
 * Periodically pulls whatever continua-scraper's RSS adapter has produced
 * into market.news_items. Same pattern as announcementsWorker.ts /
 * financialStatementCandidatesWorker.ts, including the reasoning for why
 * a one-off run uses a dedicated always-runs script instead of
 * self-detection.
 *
 * For a one-off manual run, use scripts/runNewsBridgeOnce.ts.
 */
import cron from "node-cron";
import { runNewsBridge } from "../ingestion/pipelines/newsIngestionPipeline.js";
import { collectDirectRssNews } from "../ingestion/collectors/rssNewsCollector.js";
import { env } from "../config/index.js";
import { logger } from "../monitoring/logger.js";
import { newsRepository } from "../storage/repositories/newsRepository.js";
import { publishEngineSnapshot } from "../storage/engineR2Store.js";
let revalidationCursor = "0";
let lastRevalidationAt = 0;
let running = false;
let readerRefresh = null;
let lastReaderRefreshAt = 0;
const REVALIDATION_INTERVAL_MS = 6 * 60 * 60_000;
/** Only active readers trigger this; it is not a keep-alive timer. Never hold
 * the HTTP news response open for a sleeping collector or publisher crawl. */
export function requestNewsCollection() {
    if (readerRefresh || Date.now() - lastReaderRefreshAt < 10 * 60_000)
        return;
    lastReaderRefreshAt = Date.now();
    readerRefresh = (async () => {
        const collector = env.COLLECTOR_EXECUTION_MODE !== 'actions'
            ? (env.NEWS_SCRAPER_URL ?? (env.NODE_ENV === "production" ? "https://continua-scraper.onrender.com" : undefined))
            : undefined;
        if (collector) {
            const response = await fetch(new URL("/news/refresh", collector), { method: "POST", signal: AbortSignal.timeout(25_000) }).catch(() => null);
            await response?.body?.cancel();
        }
        // Direct lightweight RSS collection keeps news fresh even when the
        // separate Render scraper service is asleep or in render-light mode.
        if (env.NODE_ENV !== "test") {
            await collectDirectRssNews("NSE").catch((err) => logger.warn({ err }, "Direct RSS refresh failed"));
        }
        await runNewsBridgeOnce();
    })().catch(err => logger.warn({ err }, "Reader-triggered news collection failed")).finally(() => { readerRefresh = null; });
}
export async function runNewsBridgeOnce() {
    if (running)
        return;
    running = true;
    try {
        const direct = env.NODE_ENV !== "test"
            ? await collectDirectRssNews("NSE").catch((err) => {
                logger.warn({ err }, "Scheduled direct RSS refresh failed");
                return { inserted: 0 };
            })
            : { inserted: 0 };
        const total = { processed: 0, withMentions: 0, withoutMentions: 0, failed: 0 };
        const batchSize = 100;
        for (let batch = 0; batch < 10; batch++) {
            const summary = await runNewsBridge("NSE", batchSize);
            total.processed += summary.processed;
            total.withMentions += summary.withMentions;
            total.withoutMentions += summary.withoutMentions;
            total.failed += summary.failed;
            if (summary.processed < batchSize || summary.failed === summary.processed)
                break;
        }
        if (total.processed > 0 || (direct?.inserted ?? 0) > 0) {
            logger.info({ ...total, directInserted: direct?.inserted ?? 0 }, "News bridge sync complete");
            const recentNews = await newsRepository.listRecent(50).catch(() => null);
            if (recentNews?.length) {
                await publishEngineSnapshot("market-news-NSE", recentNews);
            }
        }
        // Only revalidate historical news rows every 6 hours to conserve Neon bandwidth.
        if (Date.now() - lastRevalidationAt >= REVALIDATION_INTERVAL_MS) {
            lastRevalidationAt = Date.now();
            const repaired = await newsRepository.revalidateBatch(revalidationCursor, 100);
            revalidationCursor = repaired.processed < 100 ? "0" : repaired.lastId;
            logger.info(repaired, "Historical news issuer evidence revalidated");
        }
    }
    catch (err) {
        logger.error({ err }, "News bridge sync failed");
    }
    finally {
        running = false;
    }
}
export function startNewsWorker() {
    logger.info({ cron: env.NEWS_BRIDGE_CRON }, "Scheduling news bridge worker");
    return cron.schedule(env.NEWS_BRIDGE_CRON, () => { void runNewsBridgeOnce(); });
}
