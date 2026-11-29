import { simulateExecution } from "./executionSimulation.js";
import { corporateActionsRepository } from "../../storage/repositories/corporateActionsRepository.js";
import { ApiError } from "../../api/middleware/errorHandler.js";
/** Daily historical execution simulation with next-session fills, costs and volume constraints. */
import { candlesRepository } from "../../storage/repositories/candlesRepository.js";
import { sma, ema, rsi, macd } from "./indicators.js";
import { moomooEngineService } from "./moomooEngineService.js";
export const backtestService = {
    async run(req) {
        const securityId = `${req.exchange}:${req.symbol}`;
        const candles = await candlesRepository.getCandles(securityId, "1d", req.from, req.to);
        if (candles.length < 5)
            return null;
        const { signals, params } = await computeSignals(candles, req);
        const actions = await corporateActionsRepository.getBySecurity(securityId);
        if (actions.some(a => (a.type === "split" || a.type === "bonus_issue") && a.status !== "cancelled" && (a.effectiveDate ?? a.exDate ?? "") >= req.from.slice(0, 10) && (a.effectiveDate ?? a.exDate ?? "") <= req.to.slice(0, 10)))
            throw new ApiError(422, "Backtest crosses a corporate action whose historical price adjustment basis is unverified.");
        const options = { feeBps: req.feeBps ?? 20, slippageBps: req.slippageBps ?? 10, initialCapital: req.initialCapital ?? 100000, maxVolumeParticipation: req.maxVolumeParticipation ?? 0.01 };
        const result = simulateExecution(candles, signals, options);
        const trades = result.trades;
        const metrics = computeMetrics(candles, trades, result, options.initialCapital);
        const split = Math.floor(candles.length * 0.7);
        const inSample = simulateExecution(candles.slice(0, split), signals.slice(0, split), options);
        const test = simulateExecution(candles.slice(split), signals.slice(split), options);
        return {
            symbol: req.symbol, exchange: req.exchange, strategy: req.strategy, params,
            from: req.from, to: req.to, trades, metrics, equityCurve: result.equity,
            execution: { ...options, skipped: result.skipped, openPosition: result.openPosition },
            evaluation: { inSampleReturn: inSample.totalReturnPercent, outOfSampleReturn: candles.length - split >= 20 ? test.totalReturnPercent : null, splitDate: candles[split]?.timestamp ?? null },
            caveat: "Prior-session signals execute at the next session open. Includes configured fees and slippage; rejects orders above configured session-volume participation. Open positions are marked to the final close. Historical volume is a coarse execution constraint, not order-book simulation. Dividends and taxes are excluded; 70/30 chronological evaluation is not a forecast.",
        };
    },
};
async function computeSignals(candles, req) {
    const n = candles.length;
    const signals = new Array(n).fill("hold");
    if (req.strategy === "sma_cross" || req.strategy === "ema_cross") {
        const fastPeriod = req.fastPeriod ?? 10;
        const slowPeriod = req.slowPeriod ?? 30;
        const calc = req.strategy === "sma_cross" ? sma : ema;
        const fastLine = calc(candles, fastPeriod);
        const slowLine = calc(candles, slowPeriod);
        for (let i = 1; i < n; i++) {
            const f0 = fastLine[i - 1], f1 = fastLine[i], s0 = slowLine[i - 1], s1 = slowLine[i];
            if (f0 == null || f1 == null || s0 == null || s1 == null) continue;
            if (f0 <= s0 && f1 > s1) signals[i] = "buy";
            else if (f0 >= s0 && f1 < s1) signals[i] = "sell";
        }
        return { signals, params: { fastPeriod, slowPeriod } };
    }
    if (req.strategy === "macd_cross") {
        const fastPeriod = req.fastPeriod ?? 12;
        const slowPeriod = req.slowPeriod ?? 26;
        const signalPeriod = req.signalPeriod ?? 9;
        const m = macd(candles, fastPeriod, slowPeriod, signalPeriod);
        for (let i = 1; i < n; i++) {
            const m0 = m.macd[i - 1], m1 = m.macd[i], s0 = m.signal[i - 1], s1 = m.signal[i];
            if (m0 == null || m1 == null || s0 == null || s1 == null) continue;
            if (m0 <= s0 && m1 > s1) signals[i] = "buy";
            else if (m0 >= s0 && m1 < s1) signals[i] = "sell";
        }
        return { signals, params: { fastPeriod, slowPeriod, signalPeriod } };
    }
    if (req.strategy === "boll_breakout") {
        const period = req.period ?? 20;
        const width = req.width ?? 2;
        const { values: b } = await moomooEngineService.computeIndicator(candles, "BOLL", { period, width });
        for (let i = 1; i < n; i++) {
            if (b.lower[i - 1] == null || b.lower[i] == null || b.upper[i - 1] == null || b.upper[i] == null) continue;
            if (candles[i - 1].close <= b.lower[i - 1] && candles[i].close > b.lower[i]) signals[i] = "buy";
            else if (candles[i - 1].close >= b.upper[i - 1] && candles[i].close < b.upper[i]) signals[i] = "sell";
        }
        return { signals, params: { period, width } };
    }
    if (req.strategy === "kdj_cross") {
        const period = req.period ?? 9;
        const { values: k } = await moomooEngineService.computeIndicator(candles, "KDJ", { period });
        for (let i = 1; i < n; i++) {
            if (k.k[i - 1] == null || k.k[i] == null || k.d[i - 1] == null || k.d[i] == null) continue;
            if (k.k[i - 1] <= k.d[i - 1] && k.k[i] > k.d[i] && k.k[i] < 40) signals[i] = "buy";
            else if (k.k[i - 1] >= k.d[i - 1] && k.k[i] < k.d[i] && k.k[i] > 60) signals[i] = "sell";
        }
        return { signals, params: { period } };
    }
    if (req.strategy === "sar_reversal") {
        const { values: sr } = await moomooEngineService.computeIndicator(candles, "SAR", {});
        for (let i = 1; i < n; i++) {
            if (sr.trend[i - 1] === -1 && sr.trend[i] === 1) signals[i] = "buy";
            else if (sr.trend[i - 1] === 1 && sr.trend[i] === -1) signals[i] = "sell";
        }
        return { signals, params: {} };
    }
    if (req.strategy === "multi_signal") {
        const fastPeriod = req.fastPeriod ?? 12;
        const slowPeriod = req.slowPeriod ?? 26;
        const rsiPeriod = req.rsiPeriod ?? 14;
        const m = macd(candles, fastPeriod, slowPeriod, 9);
        const r = rsi(candles, rsiPeriod);
        const e20 = ema(candles, 20);
        for (let i = 1; i < n; i++) {
            if (m.histogram[i] == null || r[i] == null || e20[i] == null) continue;
            const bull = (m.histogram[i] > 0 ? 1 : 0) + (r[i] > 40 && r[i] < 65 ? 1 : 0) + (candles[i].close > e20[i] ? 1 : 0);
            const bear = (m.histogram[i] < 0 ? 1 : 0) + (r[i] > 70 || r[i] < 35 ? 1 : 0) + (candles[i].close < e20[i] ? 1 : 0);
            if (bull >= 3) signals[i] = "buy";
            else if (bear >= 2 && m.histogram[i] < 0) signals[i] = "sell";
        }
        return { signals, params: { fastPeriod, slowPeriod, rsiPeriod } };
    }
    const rsiPeriod = req.rsiPeriod ?? 14;
    const oversold = req.oversold ?? 30;
    const overbought = req.overbought ?? 70;
    const rsiLine = rsi(candles, rsiPeriod);
    for (let i = 1; i < n; i++) {
        const r0 = rsiLine[i - 1], r1 = rsiLine[i];
        if (r0 == null || r1 == null) continue;
        if (r0 <= oversold && r1 > oversold) signals[i] = "buy";
        else if (r0 >= overbought && r1 < overbought) signals[i] = "sell";
    }
    return { signals, params: { rsiPeriod, oversold, overbought } };
}
function computeMetrics(candles, trades, result, initialCapital) {
    const wins = trades.filter((t) => t.returnPercent > 0).length;
    const winRate = trades.length > 0 ? round((wins / trades.length) * 100) : null;
    const averageHoldingDays = trades.length > 0 ? round(trades.reduce((s, t) => s + t.holdingDays, 0) / trades.length) : null;
    const first = candles[0].close;
    const last = candles[candles.length - 1].close;
    const buyHoldReturnPercent = round(((last - first) / first) * 100);
    const totalReturnPercent = round(result.totalReturnPercent);
    const maxDrawdownPercent = round(result.maxDrawdownPercent);
    const eq = result.equity ?? [];
    const dailyRets = [];
    for (let i = 1; i < eq.length; i++) {
        if (eq[i - 1].value > 0) dailyRets.push(eq[i].value / eq[i - 1].value - 1);
    }
    const totalDays = Math.max(1, (Date.parse(candles[candles.length - 1].timestamp) - Date.parse(candles[0].timestamp)) / 86_400_000);
    const years = totalDays / 365.25;
    const finalMult = eq.length > 0 && initialCapital > 0 ? eq[eq.length - 1].value / initialCapital : 1;
    const annualizedReturnPercent = years >= 0.1 && finalMult > 0 ? round((Math.pow(finalMult, 1 / years) - 1) * 100) : null;
    let volatilityPercent = null, sharpeRatio = null, sortinoRatio = null;
    if (dailyRets.length >= 5) {
        const mean = dailyRets.reduce((s, x) => s + x, 0) / dailyRets.length;
        const variance = dailyRets.reduce((s, x) => s + (x - mean) ** 2, 0) / (dailyRets.length - 1);
        const sd = Math.sqrt(Math.max(0, variance));
        volatilityPercent = round(sd * Math.sqrt(252) * 100);
        if (sd > 0) sharpeRatio = round4((mean / sd) * Math.sqrt(252));
        const downVar = dailyRets.reduce((s, x) => s + Math.min(0, x) ** 2, 0) / dailyRets.length;
        const downSd = Math.sqrt(downVar);
        if (downSd > 0) sortinoRatio = round4((mean / downSd) * Math.sqrt(252));
    }
    const calmarRatio = annualizedReturnPercent != null && maxDrawdownPercent > 0 ? round4(annualizedReturnPercent / maxDrawdownPercent) : null;
    const grossWin = trades.filter((t) => t.returnPercent > 0).reduce((s, t) => s + t.returnPercent, 0);
    const grossLoss = Math.abs(trades.filter((t) => t.returnPercent < 0).reduce((s, t) => s + t.returnPercent, 0));
    const profitFactor = grossLoss > 0 ? round4(grossWin / grossLoss) : (grossWin > 0 ? 99.99 : null);
    const expectancyPercent = trades.length > 0 ? round(trades.reduce((s, t) => s + t.returnPercent, 0) / trades.length) : null;
    const bestTradePercent = trades.length > 0 ? round(Math.max(...trades.map((t) => t.returnPercent))) : null;
    const worstTradePercent = trades.length > 0 ? round(Math.min(...trades.map((t) => t.returnPercent))) : null;
    return {
        totalTrades: trades.length, winRate, totalReturnPercent, buyHoldReturnPercent,
        maxDrawdownPercent, averageHoldingDays, annualizedReturnPercent, volatilityPercent,
        sharpeRatio, sortinoRatio, calmarRatio, profitFactor, expectancyPercent,
        bestTradePercent, worstTradePercent,
    };
}
const round = (n) => Math.round(n * 100) / 100;
const round4 = (n) => Math.round(n * 10_000) / 10_000;
