/**
 * Multiple valuation models computed from real, already-ingested data
 * (financials, live quotes, stored ratios, dividend history) — nothing
 * estimated or looked up externally. Every model that can't produce a
 * number for a given security (e.g. no dividend history for a DDM, or
 * fewer than 3 sector peers for relative valuation) is OMITTED from the
 * response with a stated reason, not filled with a guess.
 *
 * These are standard, textbook formulas, not proprietary models — and
 * they're simplifications of real valuation practice (single-stage DDM
 * assumes constant growth forever; Graham Number assumes AAA-bond-yield
 * assumptions from 1970s America that don't map cleanly onto African
 * markets). The response says so. This is meant to be A starting point
 * for a user's own thinking, not a price target.
 */
import { financialsRepository } from "../../storage/repositories/financialsRepository.js";
import { scoresRepository } from "../../storage/repositories/scoresRepository.js";
import { securitiesRepository } from "../../storage/repositories/securitiesRepository.js";
import { pricesRepository } from "../../storage/repositories/pricesRepository.js";
import { corporateActionsRepository } from "../../storage/repositories/corporateActionsRepository.js";
import { trailingDividendPerShare } from "../research/dividendMetrics.js";
import { pythonCalculation } from "../research/pythonCalculations.js";
const CAVEAT = "Illustrative starting points, not price targets or investment advice. Each " +
    "model relies on simplifying assumptions (see each model's methodology) and " +
    "on the most recent annual financials on file, which may lag the current fiscal year.";
export const valuationService = {
    async compute(exchange, symbol, prefetched = null) {
        const securityId = `${exchange}:${symbol}`;
        const profile = prefetched && "profile" in prefetched
            ? prefetched.profile
            : await securitiesRepository.getCompanyProfile(exchange, symbol);
        if (!profile)
            return null;
        const quote = prefetched && "quote" in prefetched
            ? prefetched.quote
            : await pricesRepository.getQuote(securityId);
        if (!quote)
            return null;
        const currentPrice = quote.lastPrice;
        const [history, dividends] = await Promise.all([
            prefetched && "history" in prefetched
                ? prefetched.history
                : financialsRepository.getHistoricalPeriods(securityId, "annual", 10),
            prefetched && "dividends" in prefetched
                ? prefetched.dividends
                : corporateActionsRepository.getDividendsBySecurity(securityId),
        ]);
        const quoteDay = quote.timestamp.slice(0, 10);
        const eligibleFinancials = (history || [])
            .filter((row) => {
                if (!row) return false;
                const compatibleCurrency = !row.currency || row.currency === quote.currency;
                const reportedOk = !row.reportedAt || row.reportedAt.slice(0, 10) <= quoteDay;
                const periodEndOk = !row.periodEnd || row.periodEnd.slice(0, 10) <= quoteDay;
                return compatibleCurrency && reportedOk && periodEndOk;
            })
            .sort((a, b) => b.fiscalYear - a.fiscalYear);
        const latestFinancials = eligibleFinancials[0] ?? null;
        // Merge balance-sheet fields from the most recent balance-sheet row if the newest annual row is income-only.
        const latestBalance = eligibleFinancials.find((r) => r.totalEquity != null || (r.totalAssets != null && r.totalLiabilities != null));
        const datedFinancials = latestFinancials
            ? {
                  ...latestBalance,
                  ...latestFinancials,
                  totalEquity: latestFinancials.totalEquity ?? latestBalance?.totalEquity ?? null,
                  totalAssets: latestFinancials.totalAssets ?? latestBalance?.totalAssets ?? null,
                  totalLiabilities: latestFinancials.totalLiabilities ?? latestBalance?.totalLiabilities ?? null,
                  sharesOutstanding: latestFinancials.sharesOutstanding ?? latestBalance?.sharesOutstanding ?? null,
              }
            : null;
        const models = [
            await relativeValuationModel(exchange, securityId, profile.company.sectorId, currentPrice, datedFinancials),
            grahamNumberModel(currentPrice, datedFinancials),
            earningsPowerValueModel(currentPrice, datedFinancials),
            justifiedPbModel(currentPrice, datedFinancials),
            dividendDiscountModel(currentPrice, dividends),
        ];
        const result = { symbol, exchange, currentPrice, currency: quote.currency, priceAsOf: quote.timestamp, models, caveat: CAVEAT };
        return {...result, rating: await pythonCalculation('value_rating', [result, new Date().toISOString()])};
    },
};
export async function relativeValuationModel(exchange, securityId, sectorId, currentPrice, financials) {
    const methodology = "Applies the sector's average reported-annual P/E to this security's reported EPS, using the same fiscal year. Excludes this security and loss-making peers. Annual EPS is not TTM or a forward estimate; quote dates can differ.";
    if (!sectorId)
        return { model: "Relative Valuation (Sector P/E)", fairValue: null, currentPrice, upsidePercent: null, inputs: {}, methodology, unavailableReason: "No sector classification on file for this security." };
    const eps = financials?.eps ?? (financials?.sharesOutstanding > 0 ? financials.netIncome / financials.sharesOutstanding : null);
    if (!Number.isFinite(eps) || eps <= 0)
        return { model: "Relative Valuation (Sector P/E)", fairValue: null, currentPrice, upsidePercent: null, inputs: {}, methodology, unavailableReason: "Positive reported EPS available on the quote date is required; EPS is never inferred from a cached P/E." };
    const sector = await scoresRepository.getSectorAverageRatios(exchange, sectorId, securityId, financials.fiscalYear);
    if (!sector.avgPe || sector.sampleSize < 2) {
        return { model: "Relative Valuation (Sector P/E)", fairValue: null, currentPrice, upsidePercent: null, inputs: { sectorPeerCount: sector.sampleSize }, methodology, unavailableReason: `Fewer than 2 profitable, dated, same-year sector peers (found ${sector.sampleSize}) — not enough for a meaningful sector average.` };
    }
    const fairValue = round(sector.avgPe * eps);
    return {
        model: "Relative Valuation (Sector P/E)", fairValue, currentPrice,
        upsidePercent: round(((fairValue - currentPrice) / currentPrice) * 100),
        inputs: { reportedAnnualEps: round(eps), fiscalYear: financials.fiscalYear, sectorAveragePe: round(sector.avgPe), sectorPeerCount: sector.sampleSize },
        methodology,
    };
}
function resolveEquity(financials) {
    if (!financials) return null;
    if (Number.isFinite(financials.totalEquity) && financials.totalEquity > 0) return financials.totalEquity;
    if (Number.isFinite(financials.totalAssets) && Number.isFinite(financials.totalLiabilities)) {
        const derived = financials.totalAssets - financials.totalLiabilities;
        return derived > 0 ? derived : null;
    }
    return null;
}
function grahamNumberModel(currentPrice, financials) {
    const methodology = "Benjamin Graham's formula: √(22.5 × EPS × Book Value per Share). Originally calibrated for defensive-investor screening in a different era/market; treat as a conservative floor estimate, not a target.";
    if (!financials)
        return { model: "Graham Number", fairValue: null, currentPrice, upsidePercent: null, inputs: {}, methodology, unavailableReason: "No fundamentals on file for this security yet." };
    const eps = financials.eps ?? (financials.sharesOutstanding > 0 ? financials.netIncome / financials.sharesOutstanding : null);
    const effectiveShares = financials.sharesOutstanding > 0
        ? financials.sharesOutstanding
        : (eps > 0 && financials.netIncome > 0 ? financials.netIncome / eps : null);
    const equity = resolveEquity(financials);
    const bookValuePerShare = effectiveShares > 0 && equity > 0 ? equity / effectiveShares : null;
    if (eps == null || bookValuePerShare == null || eps <= 0 || bookValuePerShare <= 0) {
        return { model: "Graham Number", fairValue: null, currentPrice, upsidePercent: null, inputs: {}, methodology, unavailableReason: "Requires positive EPS, positive book value per share, and shares outstanding on file — at least one is missing or non-positive." };
    }
    const fairValue = round(Math.sqrt(22.5 * eps * bookValuePerShare));
    return {
        model: "Graham Number", fairValue, currentPrice,
        upsidePercent: round(((fairValue - currentPrice) / currentPrice) * 100),
        inputs: { eps: round(eps), bookValuePerShare: round(bookValuePerShare) },
        methodology,
    };
}
function earningsPowerValueModel(currentPrice, financials) {
    const methodology = "Capitalized Earnings Power Value (EPS / r) using a 14% Kenyan equity hurdle rate assuming zero perpetual growth. Provides a conservative floor anchored strictly to reported annual EPS.";
    const HURDLE_RATE = 0.14;
    const eps = financials?.eps ?? (financials?.sharesOutstanding > 0 && financials?.netIncome != null ? financials.netIncome / financials.sharesOutstanding : null);
    if (!Number.isFinite(eps) || eps <= 0 || currentPrice <= 0) {
        return { model: "Earnings Power Value", fairValue: null, currentPrice, upsidePercent: null, inputs: {}, methodology, unavailableReason: "Requires positive reported EPS." };
    }
    const fairValue = round(eps / HURDLE_RATE);
    return {
        model: "Earnings Power Value", fairValue, currentPrice,
        upsidePercent: round(((fairValue - currentPrice) / currentPrice) * 100),
        inputs: { reportedAnnualEps: round(eps), fiscalYear: financials.fiscalYear, requiredReturnPercent: 14 },
        methodology,
    };
}
function justifiedPbModel(currentPrice, financials) {
    const methodology = "Gordon-ROE Justified Price-to-Book model: BVPS × clamp((ROE − g) / (r − g), 0.4, 3.0) with r = 14% and g = 4%. Especially suited to Kenyan banks and balance-sheet-driven issuers.";
    const R = 0.14;
    const G = 0.04;
    if (!financials || currentPrice <= 0) {
        return { model: "Justified P/B (Gordon-ROE)", fairValue: null, currentPrice, upsidePercent: null, inputs: {}, methodology, unavailableReason: "No balance sheet on file." };
    }
    const eps = financials.eps ?? (financials.sharesOutstanding > 0 && financials.netIncome != null ? financials.netIncome / financials.sharesOutstanding : null);
    const effectiveShares = financials.sharesOutstanding > 0
        ? financials.sharesOutstanding
        : (eps > 0 && financials.netIncome > 0 ? financials.netIncome / eps : null);
    const equity = resolveEquity(financials);
    const bvps = effectiveShares > 0 && equity > 0 ? equity / effectiveShares : null;
    const roe = equity > 0 && Number.isFinite(financials.netIncome) && financials.netIncome > 0
        ? financials.netIncome / equity
        : null;
    if (!bvps || !roe || roe <= G) {
        return { model: "Justified P/B (Gordon-ROE)", fairValue: null, currentPrice, upsidePercent: null, inputs: {}, methodology, unavailableReason: "Requires positive equity, positive ROE above 4%, and share count." };
    }
    const justifiedPb = Math.max(0.4, Math.min(3.0, (roe - G) / (R - G)));
    const fairValue = round(bvps * justifiedPb);
    return {
        model: "Justified P/B (Gordon-ROE)", fairValue, currentPrice,
        upsidePercent: round(((fairValue - currentPrice) / currentPrice) * 100),
        inputs: { bookValuePerShare: round(bvps), roePercent: round(roe * 100), justifiedPb: round(justifiedPb) },
        methodology,
    };
}
export function dividendDiscountModel(currentPrice, dividends, now = new Date()) {
    const methodology = "Single-stage Gordon Growth Model: Fair Value = D₁ / (r − g), where D₁ is next year's expected dividend (TTM dividend grown by the historical growth rate), r is an assumed required return, and g is the historical dividend growth rate, capped well below r to keep the formula stable. Assumes constant growth forever, which real companies never actually deliver — treat this as illustrative for income-focused comparison, not a target.";
    const REQUIRED_RETURN = 0.12; // a generic equity-risk-premium-based assumption, not security-specific
    const payouts = dividends
        .filter((d) => d.details.type === "dividend")
        .sort((a, b) => new Date(b.exDate ?? b.announcedAt).getTime() - new Date(a.exDate ?? a.announcedAt).getTime());
    const priorEnd = new Date(now);
    priorEnd.setUTCFullYear(priorEnd.getUTCFullYear() - 1);
    const ttmDividend = trailingDividendPerShare(payouts, now);
    const priorTtmDividend = trailingDividendPerShare(payouts, priorEnd);
    if (ttmDividend == null || ttmDividend <= 0 || priorTtmDividend == null || priorTtmDividend <= 0 || currentPrice <= 0) {
        return { model: "Dividend Discount Model", fairValue: null, currentPrice, upsidePercent: null, inputs: {}, methodology, unavailableReason: "Requires positive recorded dividends in two consecutive twelve-month windows and a positive market price. Annual and semiannual payers are supported; growth is not invented." };
    }
    const growthRate = Math.max(-0.05, Math.min(0.08, (ttmDividend - priorTtmDividend) / priorTtmDividend));
    if (growthRate >= REQUIRED_RETURN) {
        return { model: "Dividend Discount Model", fairValue: null, currentPrice, upsidePercent: null, inputs: { ttmDividend: round(ttmDividend), growthRate: round(growthRate * 100) }, methodology, unavailableReason: "Estimated dividend growth rate meets or exceeds the assumed required return — the formula is undefined/unstable in this case." };
    }
    const nextYearDividend = ttmDividend * (1 + growthRate);
    const fairValue = round(nextYearDividend / (REQUIRED_RETURN - growthRate));
    return {
        model: "Dividend Discount Model", fairValue, currentPrice,
        upsidePercent: round(((fairValue - currentPrice) / currentPrice) * 100),
        inputs: { ttmDividend: round(ttmDividend), estimatedGrowthRatePercent: round(growthRate * 100), assumedRequiredReturnPercent: round(REQUIRED_RETURN * 100) },
        methodology,
    };
}
const round = (n) => Math.round(n * 100) / 100;
