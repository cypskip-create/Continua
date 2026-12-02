import {riskHistory} from './stockRisk.js';
import {riskSnapshot} from './riskSnapshot.js';
import { getEngineBundle } from "./engineBundle.js";
import { boundedResearch } from "./boundedResearch.js";
import { query } from "../../storage/db.js";
import { isoTimestamp } from "../../storage/dateTypes.js";
import { logger } from "../../monitoring/logger.js";
import { pricesRepository } from "../../storage/repositories/pricesRepository.js";
import { candlesRepository } from "../../storage/repositories/candlesRepository.js";
import { securitiesRepository } from "../../storage/repositories/securitiesRepository.js";
import { financialsRepository } from "../../storage/repositories/financialsRepository.js";
import { corporateActionsRepository } from "../../storage/repositories/corporateActionsRepository.js";
import { researchService } from "./researchService.js";
import { trailingDividendPerShare } from "./dividendMetrics.js";
import { analyzeFinancials } from "./engineAnalytics.js";
import { portfolioAnalysis, performance, } from "./enginePortfolio.js";
async function loadPortfolioPositions(userId, exchange, prefetchedInstruments) {
    const [holdingsRes, instruments] = await Promise.all([
        query("SELECT symbol,sum(shares)::float8 AS shares,max(sector) AS sector,sum(shares*avg_cost)::float8 AS cost FROM public.portfolios WHERE user_id=$1 GROUP BY symbol ORDER BY symbol", [userId]),
        prefetchedInstruments ? Promise.resolve(prefetchedInstruments) : securitiesRepository.listInstruments(exchange),
    ]);
    const holdings = holdingsRes.rows;
    const known = new Map(instruments.map((i) => [i.symbol, i]));
    // One quote read, not one concurrent database connection per holding.
    // Keep failures visible rather than silently turning an outage into zero coverage.
    const quotes = await pricesRepository.getQuotesBatch(holdings.flatMap(h => {
        const instrument = known.get(h.symbol.toUpperCase());
        return instrument ? [instrument.securityId] : [];
    }));
    const byId = new Map(quotes.map(q => [q.securityId, q]));
    const positions = holdings.map((h) => {
        const instrument = known.get(h.symbol.toUpperCase());
        const quote = instrument
            ? byId.get(instrument.securityId)
            : null;
        return {
            cost: h.cost,
            symbol: h.symbol.toUpperCase(),
            shares: h.shares,
            sector: instrument?.sector || h.sector || "Unclassified",
            price: quote?.lastPrice ?? null,
            change: quote?.change ?? null,
            volume: quote?.volume ?? null,
            currency: quote?.currency ?? "unknown",
            asOf: isoTimestamp(quote?.timestamp),
        };
    });
    return positions;
}
export async function getPortfolioOverview(userId, exchange) {
    const positions = await loadPortfolioPositions(userId, exchange);
    const analysis = portfolioAnalysis(positions);
    const covered = positions.filter((p) => p.price != null &&
        Number.isFinite(p.price) &&
        p.price > 0 &&
        p.shares > 0);
    const totalCost = covered.reduce((sum, p) => sum + p.cost, 0);
    const dates = [...new Set(covered.map((p) => p.asOf?.slice(0, 10) ?? null))];
    const sameSession = dates.length === 1 && dates[0] != null;
    const stale = covered.filter((p) => !p.asOf ||
        !Number.isFinite(Date.parse(p.asOf)) ||
        Date.now() - Date.parse(p.asOf) > 7 * 86400000 ||
        Date.parse(p.asOf) > Date.now() + 86400000);
    return {
        ...analysis,
        exchange,
        currency: covered[0]?.currency ?? null,
        totalCost: analysis.available ? totalCost : null,
        unrealized: analysis.available ? analysis.totalValue - totalCost : null,
        sessionPnl: sameSession && stale.length === 0 ? analysis.sessionPnl : null,
        sessionDate: sameSession ? dates[0] : null,
        holdingCount: positions.length,
        pricedCount: covered.length,
        warnings: [
            ...analysis.warnings,
            ...(!sameSession && covered.length
                ? [
                    "Session contribution is unavailable because quote dates differ or are missing.",
                ]
                : []),
            ...(stale.length
                ? [
                    `${stale.length} holding quotes are stale; values reflect their dated last price.`,
                ]
                : []),
        ],
        methodology: "Engine calculates recorded holdings, cost basis, allocation and unrealized changes from dated market quotes. Cash, closed trades, tax and brokerage fees are excluded.",
        generatedAt: new Date().toISOString(),
    };
}
export async function getPortfolioResearch(userId, exchange) {
    const instruments = await securitiesRepository.listInstruments(exchange), known = new Map(instruments.map((i) => [i.symbol, i]));
    const positions = await loadPortfolioPositions(userId, exchange, instruments);
    const analysis = portfolioAnalysis(positions);
    const currency = positions.find((p) => p.price != null)?.currency ?? null;
    let persistenceAvailable = true;
    const persistenceDeadline = Date.now() + 4000;
    const optionalStorage = async (request, fallback) => {
        let timer;
        try {
            const remaining = persistenceDeadline - Date.now();
            if (remaining <= 0)
                throw new Error("Portfolio persistence deadline");
            return await Promise.race([request(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Portfolio persistence deadline")), remaining); })]);
        }
        catch (err) {
            logger.warn({ err }, "Engine optional portfolio persistence unavailable");
            persistenceAvailable = false;
            return fallback;
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
    };
    // Never write a partial or mixed-session valuation as a performance snapshot.
    const dates = positions.map((p) => p.asOf?.slice(0, 10));
    const complete = positions.length > 0 &&
        analysis.available &&
        positions.every((p) => p.price != null &&
            Number.isFinite(p.price) &&
            p.price > 0 &&
            p.shares > 0 &&
            p.asOf &&
            Number.isFinite(Date.parse(p.asOf)) &&
            Date.now() - Date.parse(p.asOf) < 7 * 86400000 &&
            Date.parse(p.asOf) <= Date.now() + 86400000) &&
        new Set(dates).size === 1;
    if (complete)
        await optionalStorage(() => query("INSERT INTO market.engine_portfolio_snapshots(user_id,exchange,currency,session_date,total_value,holdings) VALUES($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT(user_id,exchange,session_date) DO UPDATE SET total_value=EXCLUDED.total_value,holdings=EXCLUDED.holdings,captured_at=now()", [
            userId,
            exchange,
            currency,
            dates[0],
            analysis.totalValue,
            JSON.stringify(positions),
        ]), null);
    const emptyRows = { rows: [], command: "SELECT", rowCount: 0, oid: 0, fields: [] };
    const [snapshotsRes, flowsRes, periodFlowsRes] = await Promise.all([
        optionalStorage(() => query(`SELECT s.session_date::text AS date,s.total_value::float8 AS value,
    COALESCE((SELECT sum(amount) FROM public.engine_cash_flows f WHERE f.user_id=s.user_id AND f.exchange=s.exchange AND f.session_date>s.session_date-interval '1 day' AND f.session_date<=s.session_date),0)::float8 AS flow
    FROM market.engine_portfolio_snapshots s WHERE user_id=$1 AND exchange=$2 ORDER BY session_date`, [userId, exchange]), emptyRows),
        optionalStorage(() => query("SELECT id,session_date::text AS date,amount::float8 AS amount,note FROM public.engine_cash_flows WHERE user_id=$1 AND exchange=$2 ORDER BY session_date DESC LIMIT 100", [userId, exchange]), emptyRows),
        optionalStorage(() => query("SELECT session_date::text AS date,sum(amount)::float8 AS amount FROM public.engine_cash_flows WHERE user_id=$1 AND exchange=$2 GROUP BY session_date", [userId, exchange]), emptyRows),
    ]);
    const snapshots = snapshotsRes.rows;
    const flows = flowsRes.rows;
    // Aggregate flows across gaps between actual valuation snapshots.
    const periodFlows = periodFlowsRes.rows;
    snapshots.forEach((s, index) => {
        if (index > 0)
            s.flow = periodFlows
                .filter((f) => f.date > snapshots[index - 1].date && f.date <= s.date)
                .reduce((sum, f) => sum + f.amount, 0);
    });
    const histories = await boundedResearch(positions.filter(p => p.price != null), async (p) => {
        const instrument = known.get(p.symbol);
        try {
            const from = new Date(Date.now() - 365 * 86400000).toISOString();
            const {bars,actions} = await riskHistory(instrument.securityId,p.asOf);
            const split = actions.some((a) => (a.type === "split" || a.type === "bonus_issue") &&
                a.status !== "cancelled" &&
                (a.effectiveDate ?? a.exDate ?? "") >= from.slice(0, 10));
            return { symbol: p.symbol, bars: split ? [] : bars.map(b => ({timestamp:b.timestamp,close:b.close,volume:b.volume,sourceUrl:b.sourceUrl})), blocked: split };
        }
        catch {
            return { symbol: p.symbol, bars: [], blocked: false };
        }
    }, 8000, 4);
    const riskHistories = histories.filter(Boolean).map(h=>({...h,sourceUrls:[...new Set(h.bars.map(b=>b.sourceUrl).filter(Boolean))],bars:h.bars.map(b=>({timestamp:b.timestamp,close:b.close}))}));
    const riskIntelligence = await riskSnapshot(userId,exchange,positions,riskHistories).catch(() => null);
    const correlations = {dates:riskIntelligence?.sampleDates??[],pairs:riskIntelligence?.pairs??[],methodology:riskIntelligence?.evidence.returnConvention??'Risk worker unavailable'};
    const dividendPositions = positions.filter(p => p.price != null).slice(0, 20);
    const dividendActions = await corporateActionsRepository.getDividendsBySecurities(
        dividendPositions.map(p => known.get(p.symbol).securityId)).catch(() => new Map());
    const dividends = await Promise.all(dividendPositions
        .map(async (p) => {
        try {
            const actions = dividendActions.get(known.get(p.symbol).securityId);
            if (!actions) throw new Error('Dividend data unavailable');
            const dps = trailingDividendPerShare(actions);
            return {
                symbol: p.symbol,
                trailingIncome: dps == null ? null : dps * p.shares,
                upcoming: actions
                    .filter((a) => a.status !== "cancelled" &&
                    a.details.type === "dividend" &&
                    a.payDate &&
                    a.payDate > new Date().toISOString().slice(0, 10))
                    .map((a) => ({
                    date: a.payDate,
                    amount: a.details.type === "dividend"
                        ? a.details.amountPerShare * p.shares
                        : 0,
                })),
            };
        }
        catch {
            return { symbol: p.symbol, trailingIncome: null, upcoming: [] };
        }
    }));
    const eligible = analysis.available ? analysis.positions : [];
    const selected = eligible.slice(0, 20);
    const bundles = await boundedResearch(selected, (p) => getEngineBundle(p.symbol, exchange));
    const companyResearch = selected.map((p, index) => ({
        symbol: p.symbol,
        weight: p.weight,
        data: bundles[index] ?? null,
    }));
    const researchBriefing = {
        covered: companyResearch.filter((c) => c.data).length,
        requested: eligible.length,
        limit: 20,
        companies: companyResearch.map((c) => ({
            symbol: c.symbol,
            weight: c.weight,
            period: c.data?.financialAnalysis.period ?? null,
            metrics: c.data?.financialAnalysis.metrics ?? {},
            findings: c.data?.financialAnalysis.findings ?? [],
            sectorNote: c.data?.financialAnalysis.sectorNote ?? null,
            facts: c.data?.briefing.facts ?? [],
            risks: c.data?.briefing.risks ?? [],
            qualityWarnings: c.data?.quality.warnings ?? [],
            unavailable: c.data?.unavailable ?? ["Company research"],
            changes: c.data?.changes.changes ?? [],
        })),
        news: companyResearch
            .flatMap((c) => (c.data?.news ?? [])
            .slice(0, 2)
            .map((n) => ({ ...n, symbol: c.symbol })))
            .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))
            .slice(0, 10),
        methodology: "Financial findings remain company-specific and retain fiscal periods. Research covers up to 20 highest-value priced holdings. No weighted valuation ratios or analyst forecasts are invented.",
    };
    const weights = Object.fromEntries(analysis.positions.map((p) => [p.symbol, p.weight]));
    if (!persistenceAvailable)
        analysis.warnings.push("Snapshot or cash-flow storage is unavailable. Holdings remain available; invested returns are withheld until storage recovers.");
    return {
        ...analysis,
        currency,
        correlations,
        risk: riskIntelligence?.legacyRisk ?? {available:false,reason:"Risk worker unavailable",symbols:[],observations:0,excludedIntervals:0,coveredWeight:0,metrics:null},
        riskIntelligence,
        researchBriefing,
        dividends,
        performance: persistenceAvailable
            ? performance(snapshots, periodFlows)
            : {
                twr: null,
                moneyWeighted: null,
                reason: "Snapshot and cash-flow storage must recover before returns can be calculated.",
            },
        snapshots,
        flows,
        methodology: "Latest-session contribution uses current share counts and quote changes. Snapshot returns describe recorded invested holdings, not brokerage total return; external flows must be entered, and cash balances are excluded.",
        historyWarnings: [
            ...(!riskIntelligence ? ["Risk Intelligence calculation is unavailable. Retry or check the configured Python worker."] : []),

            ...(positions.length > 20
                ? ["Dividend detail covers at most twenty holdings with prices."]
                : []),
            ...riskHistories
                .filter((h) => h.blocked)
                .map((h) => `${h.symbol}: correlation excluded because corporate-action adjustment basis is unverified.`),
        ],
    };
}
export async function getPeers(symbol, exchange) {
    const profile = await securitiesRepository.getCompanyProfile(exchange, symbol);
    if (!profile)
        return [];
    const candidates = (await securitiesRepository.listInstruments(exchange))
        .filter((i) => i.sector === profile.company.sectorName &&
        i.currency === profile.currency &&
        i.symbol !== symbol)
        .slice(0, 5);
    return Promise.all(candidates.map(async (peer) => {
        const [ratios, history] = await Promise.all([
            researchService.getRatios(peer.securityId).catch(() => null),
            financialsRepository.getHistoricalPeriods(peer.securityId, "annual", 2).catch(() => []),
        ]);
        const financial = analyzeFinancials(history, peer.sector ?? "");
        return {
            symbol: peer.symbol,
            name: peer.companyName,
            sector: peer.sector,
            currency: peer.currency,
            period: financial.period,
            ratios,
            metrics: financial.metrics,
        };
    }));
}
