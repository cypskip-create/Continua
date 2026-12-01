import cron from 'node-cron';
import {pool, query} from '../storage/db.js';
import {researchService} from '../services/research/researchService.js';
import {analyseMarket} from '../services/research/marketIntelligence.js';
import {screeningService} from '../services/screening/screeningService.js';
import {publishEngineSnapshot} from '../storage/engineR2Store.js';
import {ACTIVE_EXCHANGES} from '../config/index.js';
import {logger} from '../monitoring/logger.js';
let running = false;
async function publishExchangeSnapshots(exchange) {
    try {
        const [intelRows, screenerRows] = await Promise.all([
            query(`SELECT s.symbol, c.name AS sector, q.last_price AS "lastPrice", q.change_percent AS "changePercent", q.volume, q.market_cap AS "marketCap", q.event_timestamp AS timestamp
                   FROM market.live_quotes q JOIN market.securities s ON s.id=q.security_id
                   JOIN market.companies co ON co.id=s.company_id LEFT JOIN market.sectors c ON c.id=co.sector_id
                   WHERE s.exchange=$1 AND s.status='active' AND q.last_price > 0`, [exchange]),
            screeningService.screen({ exchange, sortBy: 'afriScore', sortDirection: 'desc', limit: 100 }),
        ]);
        await Promise.all([
            publishEngineSnapshot(`market-intelligence-${exchange}`, analyseMarket(intelRows.rows)),
            publishEngineSnapshot(`screener-default-${exchange}`, screenerRows),
        ]);
    } catch (err) {
        logger.warn({ exchange, err: err instanceof Error ? err.message : String(err) }, 'Automatic Engine R2 snapshot publish skipped');
    }
}
/** Reuses this process and database; no provider service or ticker worklist. */
export async function runResearchRefreshOnce() {
    if (running) return;
    running = true;
    let client, owned = false, discard = false;
    try {
        client = await pool.connect();
        owned = (await client.query("SELECT pg_try_advisory_lock(hashtextextended('continua-c-score-refresh-v2',0)) AS owned")).rows[0]?.owned === true;
        if (!owned) return;
        for (const exchange of ACTIVE_EXCHANGES) {
            await researchService.recomputeAllForExchange(exchange);
            await publishExchangeSnapshots(exchange);
        }
    } catch {discard = true; logger.warn('Scheduled research refresh unavailable; the next bounded run will retry');}
    finally {
        if (owned) await client.query("SELECT pg_advisory_unlock(hashtextextended('continua-c-score-refresh-v2',0))").catch(() => {discard = true;});
        client?.release(discard); running = false;
    }
}
export function startResearchRefreshWorker() {
    // Do not run an unthrottled full-exchange recompute on every Render cold start;
    // the scheduler's freshness-gated bootstrap and 6-hour cron handle refreshes.
    return cron.schedule('37 */6 * * *', () => {void runResearchRefreshOnce();}, {timezone: 'UTC'});
}
