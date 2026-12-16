import {Router} from 'express';
import {z} from 'zod';
import {query} from '../../storage/db.js';
import {securitiesRepository} from '../../storage/repositories/securitiesRepository.js';
import {candlesRepository} from '../../storage/repositories/candlesRepository.js';
import {getAdapter} from '../../adapters/registry.js';
import {env} from '../../config/index.js';
import {asyncHandler, ApiError} from '../middleware/errorHandler.js';
import {validateQuery, getQuery} from '../middleware/validateQuery.js';
import {cache} from '../../storage/cache.js';
import {publisherCloseQuery,legacyProviderCloseQuery} from '../../storage/repositories/publisherCandleQuery.js';

const liveHistoryCooldown = new Map();
const LIVE_HISTORY_COOLDOWN_MS = 15 * 60_000;
const inFlightLiveHistory = new Map();

async function hydrateStaleDailyCloses(security, from, to, existingRows) {
    if (env.ADAPTER_MODE !== 'live' || env.NODE_ENV === 'test') return existingRows;
    const latestDate = existingRows.reduce((max, r) => (r?.date && r.date > max ? r.date : max), '');
    const toMs = Date.parse(`${to}T00:00:00Z`);
    const latestMs = latestDate ? Date.parse(`${latestDate}T00:00:00Z`) : 0;
    const staleDays = Number.isFinite(toMs) && Number.isFinite(latestMs) && latestMs > 0
        ? (toMs - latestMs) / 86_400_000
        : Infinity;
    const spanDays = Number.isFinite(toMs) && Number.isFinite(Date.parse(`${from}T00:00:00Z`))
        ? (toMs - Date.parse(`${from}T00:00:00Z`)) / 86_400_000
        : 30;
    // Skip live fallback if DB already has fresh closes (within 3 calendar days of window end
    // and sufficient coverage for the requested window).
    if (staleDays <= 3 && (existingRows.length >= 5 || spanDays <= 7)) return existingRows;
    const symbol = security.symbol.toUpperCase();
    const lastAttempt = liveHistoryCooldown.get(symbol) ?? 0;
    if (Date.now() - lastAttempt < LIVE_HISTORY_COOLDOWN_MS && !inFlightLiveHistory.has(symbol)) {
        return existingRows;
    }
    let job = inFlightLiveHistory.get(symbol);
    if (!job) {
        liveHistoryCooldown.set(symbol, Date.now());
        job = (async () => {
            try {
                const adapter = getAdapter('NSE');
                const fetchFrom = from < new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10)
                    ? from
                    : new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
                const raw = await adapter.getCandles(symbol, '1d', `${fetchFrom}T00:00:00.000Z`, `${to}T23:59:59.999Z`);
                if (Array.isArray(raw) && raw.length > 0) {
                    const cleanBars = raw.filter((c) => Number.isFinite(c?.close) && c.close > 0 && typeof c?.timestamp === 'string');
                    if (cleanBars.length > 0) {
                        void candlesRepository.upsertCandlesBatch(cleanBars).catch(() => {});
                        return cleanBars.map((c) => ({
                            securityId: security.id,
                            date: c.timestamp.slice(0, 10),
                            close: c.close,
                            volume: null,
                            adjustment: 'unknown',
                            sourceUrl: c.sourceUrl ?? 'https://live.mystocks.co.ke/',
                            basis: 'daily_close_only',
                            open: null,
                            high: null,
                            low: null,
                        }));
                    }
                }
            } catch {
                // Non-fatal: return whatever stored closes exist.
            }
            return [];
        })().finally(() => {
            inFlightLiveHistory.delete(symbol);
        });
        inFlightLiveHistory.set(symbol, job);
    }
    // When stored closes already exist, never stall the HTTP response waiting for
    // external scraping — refresh asynchronously in background and serve immediately.
    if (existingRows.length > 0) {
        void job;
        return existingRows;
    }
    const fetched = await job;
    if (!fetched.length) return existingRows;
    const byDate = new Map();
    for (const r of existingRows) {
        if (r?.date) byDate.set(r.date, r);
    }
    for (const r of fetched) {
        if (r?.date && r.date >= from && r.date <= to && !byDate.has(r.date)) {
            byDate.set(r.date, r);
        }
    }
    return [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

// Same explicitly close-only contract as the native Go candidate. No flat OHLC.
export const priceHistoryRoutes = Router();
const date = z.string().date();
const schema = z.object({exchange: z.literal('NSE').default('NSE'), from: date.optional(), to: date.optional()}).strict();
const batchSchema = z.object({
    exchange: z.literal('NSE').default('NSE'),
    symbols: z.string().min(1).max(600),
    from: date.optional(),
    to: date.optional(),
}).strict();

// Batched multi-symbol daily close history so portfolio charts fetch ALL holdings'
// full price history in a single HTTP round-trip instead of N parallel requests.
priceHistoryRoutes.get('/price-history/batch', validateQuery(batchSchema), asyncHandler(async (req, res) => {
    const input = getQuery(req), now = new Date(), to = input.to ?? now.toISOString().slice(0, 10);
    const from = input.from ?? new Date(now.getTime() - 3652 * 86400000).toISOString().slice(0, 10);
    if (from > to || to > now.toISOString().slice(0, 10) || Date.parse(to) - Date.parse(from) > 36525 * 86400000) {
        throw new ApiError(400, 'Invalid history date range');
    }
    const symbols = [...new Set(
        input.symbols.split(',').map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9.-]{1,20}$/.test(s)),
    )].slice(0, 40);
    if (!symbols.length) throw new ApiError(400, 'At least one valid stock symbol is required');
    const securities = await securitiesRepository.getBySymbols('NSE', symbols);
    const entries = await Promise.all(securities.map(async (security) => {
        const storedRows = await dailyCloseHistory(security.id, from, to);
        const rows = await hydrateStaleDailyCloses(security, from, to, storedRows);
        return [security.symbol.toUpperCase(), rows];
    }));
    const data = Object.fromEntries(entries);
    res.json({ data, basis: 'daily_close_only', ohlcAvailable: false, missingVolumeIsZero: false });
}));

priceHistoryRoutes.get('/price-history/:symbol', validateQuery(schema), asyncHandler(async (req, res) => {
    const symbol = String(req.params.symbol).toUpperCase();
    if (!/^[A-Z0-9.-]{1,20}$/.test(symbol)) throw new ApiError(400, 'Invalid stock symbol');
    const input = getQuery(req), now = new Date(), to = input.to ?? now.toISOString().slice(0, 10);
    const from = input.from ?? new Date(now.getTime() - 3652 * 86400000).toISOString().slice(0, 10);
    if (from > to || to > now.toISOString().slice(0, 10) || Date.parse(to) - Date.parse(from) > 36525 * 86400000) throw new ApiError(400, 'Invalid history date range');
    const security = await securitiesRepository.getBySymbol('NSE', symbol);
    if (!security) throw new ApiError(404, 'Unknown stock symbol');
    const storedRows = await dailyCloseHistory(security.id, from, to);
    const rows = await hydrateStaleDailyCloses(security, from, to, storedRows);
    res.json({data: rows, basis: 'daily_close_only', ohlcAvailable: false, missingVolumeIsZero: false});
}));
let observedDailyClosesPresentPromise;
function hasObservedDailyClosesTable() {
    if (!observedDailyClosesPresentPromise) {
        observedDailyClosesPresentPromise = query("SELECT to_regclass('market.observed_daily_closes') IS NOT NULL AS present")
            .then((res) => Boolean(res.rows[0]?.present))
            .catch(() => {
                observedDailyClosesPresentPromise = undefined;
                return false;
            });
    }
    return observedDailyClosesPresentPromise;
}

export async function dailyCloseHistory(securityId, from, to) {
    return cache.getOrSet(`daily-close-v2:${securityId}:${from}:${to}`, 300_000, async () => {
        const present = await hasObservedDailyClosesTable();
        const [retainedRes, published, legacy] = await Promise.all([
            present
                ? query(`SELECT c.security_id AS "securityId",to_char(c.observed_date,'YYYY-MM-DD') AS date,
            c.close,c.volume,c.adjustment,c.source_url AS "sourceUrl",c.source_id AS "sourceId",'daily_close_only' AS basis,
            NULL::numeric AS open,NULL::numeric AS high,NULL::numeric AS low
            FROM market.observed_daily_closes c JOIN scraping.sources src ON src.id=c.source_id
            WHERE c.security_id=$1 AND c.observed_date BETWEEN $2::date AND $3::date AND src.enabled AND src.redistribution_allowed=true
            AND src.config->>'closeMappingApproved'='publisher-daily-close-v1'
            AND length(trim(src.config->>'permissionReference')) BETWEEN 1 AND 200 ORDER BY c.observed_date,c.source_id LIMIT 10001`, [securityId, from, to])
                : Promise.resolve({ rows: [] }),
            query(publisherCloseQuery, [securityId, '1d', from, to + 'T23:59:59.999Z']),
            // These two adapters historically stored closing-price observations as flat
            // OHLC. Expose only the actually observed close; MyStocks volume was a
            // placeholder, not a reported daily volume. No database rewrite is needed.
            query(legacyProviderCloseQuery, [securityId, from, to]),
        ]);
        const retained = retainedRes.rows;
        if (retained.length + published.rows.length + legacy.rows.length > 10000) throw new ApiError(503, 'Daily price history exceeds the bounded response limit');
        return [...retained, ...published.rows, ...legacy.rows];
    });
}
