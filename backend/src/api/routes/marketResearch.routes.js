import { Router } from "express";
import { query } from "../../storage/db.js";
import { cache } from "../../storage/cache.js";
import { readEngineSnapshot, publishEngineSnapshot } from "../../storage/engineR2Store.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { analyseMarket, } from "../../services/research/marketIntelligence.js";
import { ACTIVE_EXCHANGES } from "../../config/index.js";
import { moomooEngineService } from "../../services/technical/moomooEngineService.js";
import { loadTechnicalBars } from "../../services/technical/technicalBars.js";

export const MARKET_INTELLIGENCE_SQL = `SELECT s.symbol, c.name AS sector, q.last_price AS "lastPrice", q.open, q.high, q.low,
    q.previous_close AS "previousClose", q.change_percent AS "changePercent", q.volume, q.market_cap AS "marketCap",
    q.event_timestamp AS timestamp, stats.avg_vol_20d AS "avgVolume20d", stats.w52_high AS "week52High", stats.w52_low AS "week52Low"
    FROM market.live_quotes q
    JOIN market.securities s ON s.id = q.security_id
    JOIN market.companies co ON co.id = s.company_id
    LEFT JOIN market.sectors c ON c.id = co.sector_id
    LEFT JOIN LATERAL (
        SELECT
            AVG(CASE WHEN cd.bar_time >= now() - interval '35 days' AND cd.volume > 0 THEN cd.volume END) AS avg_vol_20d,
            MAX(cd.high) AS w52_high,
            MIN(NULLIF(cd.low, 0)) AS w52_low
        FROM market.candles cd
        WHERE cd.security_id = s.id AND cd.interval = '1d' AND cd.bar_time >= now() - interval '370 days'
    ) stats ON true
    WHERE s.exchange = $1 AND s.status = 'active' AND q.last_price > 0`;

export const marketResearchRoutes = Router();
marketResearchRoutes.get("/market-research/intelligence", asyncHandler(async (req, res) => {
    const rawEx = String(req.query.exchange || "NSE").toUpperCase();
    const exchange = ACTIVE_EXCHANGES.includes(rawEx) ? rawEx : "NSE";
    const data = await cache.getOrSet(`market:intelligence:${exchange}`, 60_000, async () => {
        const fromR2 = await readEngineSnapshot(`market-intelligence-${exchange}`, 5 * 60_000);
        if (fromR2) return fromR2;
        const result = await query(MARKET_INTELLIGENCE_SQL, [exchange]);
        const analysed = analyseMarket(result.rows);
        void publishEngineSnapshot(`market-intelligence-${exchange}`, analysed);
        return analysed;
    });
    res.json({ data });
}));
marketResearchRoutes.get("/market-research/scanner", asyncHandler(async (req, res) => {
    const rawEx = String(req.query.exchange || "NSE").toUpperCase();
    const exchange = ACTIVE_EXCHANGES.includes(rawEx) ? rawEx : "NSE";
    const data = await cache.getOrSet(`market:signal-scanner:${exchange}`, 5 * 60_000, async () => {
        const fromR2 = await readEngineSnapshot(`market-scanner-${exchange}`, 15 * 60_000);
        if (fromR2) return fromR2;
        const secRes = await query(`SELECT s.symbol, co.name
            FROM market.securities s
            JOIN market.companies co ON co.id = s.company_id
            LEFT JOIN market.live_quotes q ON q.security_id = s.id
            WHERE s.exchange = $1 AND s.status = 'active'
            ORDER BY COALESCE(q.volume, 0) DESC, COALESCE(q.market_cap, 0) DESC
            LIMIT 45`, [exchange]);
        const toIso = new Date().toISOString();
        const fromIso = new Date(Date.now() - 220 * 86_400_000).toISOString();
        const universe = [];
        for (const row of secRes.rows) {
            const loaded = await loadTechnicalBars(exchange, row.symbol, fromIso, toIso).catch(() => null);
            if (loaded?.bars?.length >= 20) {
                universe.push({ symbol: row.symbol, name: row.name, candles: loaded.bars.slice(-140) });
            }
        }
        if (universe.length === 0) {
            return { scanned: 0, strongBuy: [], strongSell: [], activeSignals: [], activePatterns: [], all: [], generatedAt: new Date().toISOString() };
        }
        const scanned = await moomooEngineService.scanMarketSignals(universe);
        const payload = { ...scanned, exchange, generatedAt: new Date().toISOString() };
        void publishEngineSnapshot(`market-scanner-${exchange}`, payload);
        return payload;
    });
    res.json({ data });
}));
marketResearchRoutes.get("/market-research/records", asyncHandler(async (_req, res) => {
    // A pending migration is a coverage state, not a broken Markets page. Other DB errors still propagate.
    const data = await cache.getOrSet("market:research-records:NSE", 5 * 60_000, async () => {
        try {
            const result = await query(`SELECT id, kind, title, symbol, observed_at AS "observedAt", source_url AS "sourceUrl", payload
          FROM market.research_records WHERE verified_at IS NOT NULL ORDER BY observed_at DESC LIMIT 500`);
            return { records: result.rows, available: true };
        }
        catch (error) {
            if (error.code !== "42P01")
                throw error;
            return { records: [], available: false };
        }
    });
    res.json({ data });
}));
marketResearchRoutes.get("/market-research/earnings", asyncHandler(async (_req, res) => {
    const data = await cache.getOrSet("market:earnings:NSE", 5 * 60_000, async () => {
        const result = await query(`SELECT e.id, s.symbol, c.name AS "companyName", e.fiscal_year AS "fiscalYear",
        e.fiscal_quarter AS "fiscalQuarter", e.expected_date AS "expectedDate", e.reported_date AS "reportedDate",
        e.eps_actual AS "epsActual", e.eps_estimate AS "epsEstimate", e.revenue_actual AS "revenueActual", e.revenue_estimate AS "revenueEstimate"
        FROM market.earnings_events e JOIN market.securities s ON s.id=e.security_id JOIN market.companies c ON c.id=s.company_id
        WHERE s.exchange='NSE' AND s.status <> 'delisted' ORDER BY COALESCE(e.reported_date,e.expected_date) DESC NULLS LAST LIMIT 300`);
        return result.rows;
    });
    res.json({ data });
}));
