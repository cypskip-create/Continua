import { financialsRepository } from '../../storage/repositories/financialsRepository.js';
import { pricesRepository } from '../../storage/repositories/pricesRepository.js';
import { candlesRepository } from '../../storage/repositories/candlesRepository.js';
import {
    lookupPreparedRatio,
    prepareAnnualPeriods,
    sweepValuationRatiosOnly,
    sweepValuationSeries,
} from './valuationHistory.js';

const VALUATION_BASIS = 'Annual reported financials available on each observation date; not TTM or forward. Historical closes and the latest quote are distinct dated observations.';

function extractDailyEntries(candles) {
    const daily = new Map();
    for (let i = 0; i < candles.length; i++) {
        const c = candles[i];
        if (c.close > 0 && Number.isFinite(c.close)) {
            daily.set(c.timestamp.slice(0, 10), c);
        }
    }
    const entries = new Array(daily.size);
    let idx = 0;
    let sorted = true;
    let prevDate = '';
    for (const [date, c] of daily) {
        if (date < prevDate) sorted = false;
        prevDate = date;
        entries[idx++] = { date, time: Date.parse(c.timestamp), close: c.close };
    }
    if (!sorted) {
        entries.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    }
    return entries;
}

export async function valuationHistoryMulti(exchange, symbol, ratios, years, options = {}) {
    const id = `${exchange}:${symbol}`;
    const now = new Date();
    const from = new Date(now.getTime() - years * 365.25 * 86400000).toISOString();
    const [periods, quote, candles] = await Promise.all([
        financialsRepository.getHistoricalPeriods(id, 'annual', 50),
        options.skipQuote ? null : pricesRepository.getQuote(id),
        candlesRepository.getCandles(id, '1d', from, now.toISOString()),
    ]);
    const dailyEntries = extractDailyEntries(candles);
    const prepared = prepareAnnualPeriods(periods);
    if (options.ratiosOnly) {
        const ratioSeries = sweepValuationRatiosOnly(prepared, dailyEntries, ratios);
        return { symbol, periods, ratioSeries };
    }
    const seriesByRatio = {};
    for (const ratio of ratios) {
        const points = sweepValuationSeries(prepared, dailyEntries, ratio);
        const current = quote
            ? {
                date: quote.timestamp.slice(0, 10),
                time: Date.parse(quote.timestamp),
                ...lookupPreparedRatio(prepared, quote.lastPrice, quote.timestamp, ratio),
            }
            : null;
        seriesByRatio[ratio] = {
            symbol,
            ratio,
            current,
            points,
            lastHistoricalDate: points.at(-1)?.date ?? null,
            basis: VALUATION_BASIS,
        };
    }
    return { symbol, periods, seriesByRatio };
}

export async function valuationHistory(exchange, symbol, ratio, years) {
    const { seriesByRatio } = await valuationHistoryMulti(exchange, symbol, [ratio], years);
    return seriesByRatio[ratio];
}

