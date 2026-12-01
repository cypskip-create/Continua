import { loadTechnicalBars } from "./technicalBars.js";
import { sma, ema, rsi, macd } from "./indicators.js";
import { moomooEngineService, MOOMOO_EXTRA_INDICATORS } from "./moomooEngineService.js";
export const indicatorsService = {
    async compute(req, observations) {
        const loaded = observations
            ? { bars: observations, basis: "ohlc_candles" }
            : await loadTechnicalBars(req.exchange, req.symbol, req.from, req.to);
        const candles = loaded.bars;
        if (candles.length === 0)
            return null;
        const timestamps = candles.map((c) => c.timestamp);
        const basis = loaded.basis;
        switch (req.type) {
            case "SMA": {
                const values = sma(candles, req.period ?? 20);
                return { symbol: req.symbol, exchange: req.exchange, type: "SMA", basis, timestamps, values, latest: lastNonNull(values) };
            }
            case "EMA": {
                const values = ema(candles, req.period ?? 20);
                return { symbol: req.symbol, exchange: req.exchange, type: "EMA", basis, timestamps, values, latest: lastNonNull(values) };
            }
            case "RSI": {
                const values = rsi(candles, req.period ?? 14);
                return { symbol: req.symbol, exchange: req.exchange, type: "RSI", basis, timestamps, values, latest: lastNonNull(values) };
            }
            case "MACD": {
                const values = macd(candles, req.fast ?? 12, req.slow ?? 26, req.signal ?? 9);
                const n = values.macd.length;
                return {
                    symbol: req.symbol, exchange: req.exchange, type: "MACD", basis, timestamps, values,
                    latest: { macd: values.macd[n - 1] ?? null, signal: values.signal[n - 1] ?? null, histogram: values.histogram[n - 1] ?? null },
                };
            }
            default: {
                if (!MOOMOO_EXTRA_INDICATORS.has(req.type))
                    return null;
                const params = {};
                if (req.period != null) params.period = req.period;
                if (req.fast != null) params.fast = req.fast;
                if (req.slow != null) params.slow = req.slow;
                if (req.signal != null) params.signal = req.signal;
                if (req.width != null) params.width = req.width;
                const { values, latest } = await moomooEngineService.computeIndicator(candles, req.type, params);
                return { symbol: req.symbol, exchange: req.exchange, type: req.type, basis, timestamps, values, latest };
            }
        }
    },
    async signals(exchange, symbol, from, to) {
        const { bars: candles, basis } = await loadTechnicalBars(exchange, symbol, from, to);
        if (candles.length === 0) return null;
        return { symbol, exchange, basis, ...(await moomooEngineService.detectSignals(candles)) };
    },
    async patterns(exchange, symbol, from, to) {
        const { bars: candles, basis } = await loadTechnicalBars(exchange, symbol, from, to);
        if (candles.length === 0) return null;
        return { symbol, exchange, basis, ...(await moomooEngineService.detectPatterns(candles)) };
    },
    async summary(exchange, symbol, from, to) {
        const { bars: candles, basis } = await loadTechnicalBars(exchange, symbol, from, to);
        if (candles.length === 0) return null;
        const result = await moomooEngineService.technicalSummary(candles);
        return result ? { symbol, exchange, basis, observations: candles.length, ...result } : null;
    },
    async evaluateFormula(exchange, symbol, formula, params, from, to) {
        const { bars: candles, basis } = await loadTechnicalBars(exchange, symbol, from, to);
        if (candles.length === 0) return null;
        return { symbol, exchange, basis, ...(await moomooEngineService.evaluateFormula(candles, formula, params)) };
    },
    async computeMany(requests) {
        // Job-scoped reuse only: no persistent rights/freshness cache and no
        // shortened history. Each calculation receives the same observations.
        const pending=new Map();
        return Promise.all(requests.map(async req=>{
            const key=JSON.stringify([req.exchange,req.symbol,req.from,req.to]);
            if(!pending.has(key))pending.set(key,loadTechnicalBars(req.exchange,req.symbol,req.from,req.to));
            const loaded = await pending.get(key);
            return indicatorsService.compute(req, loaded.bars);
        }));
    },
};
function lastNonNull(series) {
    for (let i = series.length - 1; i >= 0; i--) {
        if (series[i] != null)
            return series[i];
    }
    return null;
}
