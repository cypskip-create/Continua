import { startEngineMonitorWorker } from "./engineMonitorWorker.js";
import {startOwnedApplicationWorker} from './ownedApplicationWorker.js';
import { startDocumentPublicationWorker } from './documentPublicationWorker.js';
import { serialBootstrap } from './serialBootstrap.js';
import {startResearchRefreshWorker, runResearchRefreshOnce} from './researchRefreshWorker.js';
/**
 * Live prices are the latency-critical path. Start their recurring workers
 * and first ingestion immediately; do not hold them behind slow candle,
 * filing, or scraper backfills. The enrichment bootstrap still preserves
 * its own FK ordering and performs a second price pass after reference data
 * is present, which covers a genuinely empty database.
 */
import { runFinancialsSyncOnce, startFinancialsWorker } from "./financialsWorker.js";
import { runCorporateActionsSyncOnce, startCorporateActionsWorker } from "./corporateActionsWorker.js";
import { runCandlesBackfillOnce, startCandlesWorker } from "./candlesWorker.js";
import { runPriceIngestionOnce, startPriceWorker } from "./priceWorker.js";
import { runIndexIngestionOnce, startIndexWorker } from "./indexWorker.js";
import { runAnnouncementsBridgeOnce, startAnnouncementsWorker } from "./announcementsWorker.js";
import { runFinancialCandidatesBridgeOnce, startFinancialCandidatesWorker } from "./financialStatementCandidatesWorker.js";
import { runNewsBridgeOnce, startNewsWorker } from "./newsWorker.js";
import { logger } from "../monitoring/logger.js";
import { query } from "../storage/db.js";
async function recentlyCompleted(dataset, maxAgeMinutes) {
    try {
        const res = await query(
            `SELECT 1 FROM market.ingestion_logs
             WHERE dataset = $1 AND status IN ('success', 'partial')
               AND COALESCE(record_count, 0) > 0
               AND finished_at >= now() - ($2::text || ' minutes')::interval
             LIMIT 1`,
            [dataset, String(maxAgeMinutes)],
        );
        return res.rowCount > 0;
    }
    catch {
        return false;
    }
}
export async function startAllWorkers() {
    const ownedApplicationTask = startOwnedApplicationWorker();
    const researchRefreshTask = startResearchRefreshWorker();
    const engineMonitorTask = startEngineMonitorWorker();
    const stopPriceWorker = startPriceWorker();
    const stopIndexWorker = startIndexWorker();
    const financialsTask = startFinancialsWorker();
    const corporateActionsTask = startCorporateActionsWorker();
    const candlesTask = startCandlesWorker();
    const announcementsTask = startAnnouncementsWorker();
    const financialCandidatesTask = startFinancialCandidatesWorker();
    const documentPublicationTask = startDocumentPublicationWorker();
    const newsTask = startNewsWorker();
    // Defer startup ingestion passes slightly so the very first user requests after a
    // Render cold start get 100% of CPU and database pool capacity immediately.
    const livePassTimer = setTimeout(() => {
        void Promise.allSettled([
            runPriceIngestionOnce({ respectTradingCalendar: false }),
            runIndexIngestionOnce({ respectTradingCalendar: false }),
            runNewsBridgeOnce(),
        ]).then((results) => {
            results.forEach((result, index) => {
                if (result.status === "rejected") {
                    logger.error({ err: result.reason, worker: ["prices", "indices", "news"][index] }, "Initial live-data pass failed");
                }
            });
        });
    }, 6_000);
    livePassTimer.unref?.();
    // Enrichment is deliberately detached from service readiness and freshness-gated
    // so Render free-tier cold starts after 15m idle do not hammer Neon bandwidth.
    const enrichmentTimer = setTimeout(() => {
    void (async () => {
        const [candlesFresh, financialsFresh, announcementsFresh, candidatesFresh] = await Promise.all([
            recentlyCompleted("candle", 360),
            recentlyCompleted("financials", 360),
            recentlyCompleted("announcement", 120),
            recentlyCompleted("financial_statement_candidate", 240),
        ]);
        logger.info({ candlesFresh, financialsFresh, announcementsFresh, candidatesFresh }, "Evaluating freshness-gated background bootstrap…");
        if (!financialsFresh)
            await runFinancialsSyncOnce();
        await serialBootstrap([
            ...(!financialsFresh ? [{ name: 'actions', run: runCorporateActionsSyncOnce }] : []),
            ...(!announcementsFresh ? [{ name: 'announcements', run: runAnnouncementsBridgeOnce }] : []),
            ...(!candidatesFresh ? [{ name: 'financial-candidates', run: runFinancialCandidatesBridgeOnce }] : []),
            ...(!candlesFresh ? [{ name: 'candles', run: runCandlesBackfillOnce }] : []),
        ], (worker, err) => logger.error({ err, worker }, 'Enrichment failed; continuing independent workers'));
        if (!financialsFresh || !candlesFresh) {
            await Promise.allSettled([
                runPriceIngestionOnce({ respectTradingCalendar: false }),
                runIndexIngestionOnce({ respectTradingCalendar: false }),
            ]);
            await runResearchRefreshOnce();
        }
        logger.info("Background bootstrap complete");
    })().catch((err) => logger.error({ err }, "Background bootstrap failed"));
    }, 12_000);
    enrichmentTimer.unref?.();
    logger.info("All recurring workers started; enrichment deferred for fast cold start");
    return () => {
        clearTimeout(livePassTimer);
        clearTimeout(enrichmentTimer);
        ownedApplicationTask.stop();
        researchRefreshTask.stop();
        engineMonitorTask.stop();
        stopPriceWorker();
        stopIndexWorker();
        financialsTask.stop();
        corporateActionsTask.stop();
        candlesTask.stop();
        announcementsTask.stop();
        financialCandidatesTask.stop();
        documentPublicationTask.stop();
        newsTask.stop();
    };
}
