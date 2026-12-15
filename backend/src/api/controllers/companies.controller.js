import { securitiesRepository } from "../../storage/repositories/securitiesRepository.js";
import { financialsRepository } from "../../storage/repositories/financialsRepository.js";
import { corporateActionsRepository } from "../../storage/repositories/corporateActionsRepository.js";
import { candlesRepository } from "../../storage/repositories/candlesRepository.js";
import { quoteService } from "../../services/marketData/quoteService.js";
import { researchService } from "../../services/research/researchService.js";
import { marketStatistics } from "../../services/marketData/marketStatistics.js";
import { valuationService } from "../../services/technical/valuationService.js";
import { dailyCloseHistory } from "../routes/priceHistory.routes.js";
import { cache } from "../../storage/cache.js";
import { ApiError } from "../middleware/errorHandler.js";
import { getQuery } from "../middleware/validateQuery.js";

export const companiesController = {
    async getProfile(req, res) {
        const { symbol } = req.params;
        const { exchange } = getQuery(req);
        const profile = await securitiesRepository.getCompanyProfile(exchange, symbol.toUpperCase());
        if (!profile)
            throw new ApiError(404, `No company found for ${symbol} on ${exchange}`);
        res.json({ data: profile });
    },

    /** Single-call Moomoo-style aggregated Stock Detail snapshot.
     *  Returns quote, full daily history, company profile, C-Score/ratios,
     *  market statistics, annual & quarterly financials (income, balance sheet,
     *  cash flow), dividends, corporate actions, earnings, ownership, and
     *  intrinsic valuation in one parallel server-side read. */
    async getSnapshot(req, res) {
        const symbol = String(req.params.symbol ?? "").toUpperCase();
        if (!/^[A-Z0-9.-]{1,20}$/.test(symbol)) {
            throw new ApiError(400, "Invalid stock symbol");
        }
        const { exchange } = getQuery(req);
        const snapshot = await cache.getOrSet(`stock-snapshot-v1:${exchange}:${symbol}`, 20_000, async () => {
            const profile = await securitiesRepository.getCompanyProfile(exchange, symbol);
            if (!profile) return null;
            const securityId = profile.id;
            const now = new Date();
            const to = now.toISOString().slice(0, 10);
            const from10y = new Date(now.getTime() - 3652 * 86_400_000).toISOString().slice(0, 10);
            const from1y = new Date(now.getTime() - 366 * 86_400_000).toISOString().slice(0, 10);

            const [
                quoteRes,
                historyRes,
                candles1yRes,
                annualRes,
                quarterlyRes,
                dividendsRes,
                actionsRes,
                earningsRes,
                ownershipRes,
                ratiosRes,
                scoreRes,
                valuationRes,
            ] = await Promise.allSettled([
                quoteService.getQuote(exchange, symbol),
                exchange === "NSE" ? dailyCloseHistory(securityId, from10y, to) : Promise.resolve([]),
                candlesRepository.getCandles(securityId, "1d", from1y, now.toISOString()),
                financialsRepository.getHistoricalPeriods(securityId, "annual", 10),
                financialsRepository.getHistoricalPeriods(securityId, "quarterly", 12),
                corporateActionsRepository.getDividendsBySecurity(securityId),
                corporateActionsRepository.getBySecurity(securityId),
                corporateActionsRepository.getEarningsBySecurity(securityId),
                corporateActionsRepository.getOwnership(securityId),
                researchService.getRatios(securityId),
                researchService.getAfriScore(securityId),
                Promise.race([
                    valuationService.compute(exchange, symbol).catch(() => null),
                    new Promise((resolve) => setTimeout(() => resolve(null), 4_000)),
                ]),
            ]);

            const quote = quoteRes.status === "fulfilled" ? quoteRes.value : null;
            const history = historyRes.status === "fulfilled" ? historyRes.value : [];
            const candles1y = candles1yRes.status === "fulfilled" ? candles1yRes.value : [];
            const annualFinancials = annualRes.status === "fulfilled" ? annualRes.value : [];
            const quarterlyFinancials = quarterlyRes.status === "fulfilled" ? quarterlyRes.value : [];
            const dividends = dividendsRes.status === "fulfilled" ? dividendsRes.value : [];
            const corporateActions = actionsRes.status === "fulfilled" ? actionsRes.value : [];
            const earnings = earningsRes.status === "fulfilled" ? earningsRes.value : [];
            const ownership = ownershipRes.status === "fulfilled" ? ownershipRes.value : [];
            const ratios = ratiosRes.status === "fulfilled" ? ratiosRes.value : null;
            let score = scoreRes.status === "fulfilled" ? scoreRes.value : null;
            if (score?.inputs?.methodologyVersion !== "continua-c-score-v2") score = null;
            const valuation = valuationRes.status === "fulfilled" ? valuationRes.value : null;

            const recentCloses = history.filter((r) => typeof r?.date === "string" && r.date >= from1y);
            const statistics = marketStatistics(quote, annualFinancials, candles1y, recentCloses, now);
            const research = ratios && score
                ? { ratios, score }
                : {
                    ratios: ratios ?? { securityId, asOf: null },
                    score: null,
                    status: "insufficient_evidence",
                    reason: "Comparable financial evidence is not available yet. No score is fabricated.",
                };

            return {
                symbol,
                exchange,
                asOf: now.toISOString(),
                quote,
                profile,
                history,
                statistics,
                research,
                financials: {
                    annual: annualFinancials,
                    quarterly: quarterlyFinancials,
                },
                dividends,
                corporateActions,
                earnings,
                ownership,
                valuation,
            };
        });
        if (!snapshot) {
            throw new ApiError(404, `No company found for ${symbol} on ${exchange}`);
        }
        res.json({ data: snapshot });
    },
};
