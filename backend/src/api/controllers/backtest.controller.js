import { z } from "zod";
import { backtestService } from "../../services/technical/backtestService.js";
import { ApiError } from "../middleware/errorHandler.js";
import { ACTIVE_EXCHANGES } from "../../config/index.js";
const isoDateString = z.string().refine((v) => !Number.isNaN(Date.parse(v)));
const BacktestBodySchema = z.object({
    exchange: z.enum(ACTIVE_EXCHANGES).default("NSE"),
    symbol: z.string().min(1).max(20),
    strategy: z.enum(["sma_cross", "ema_cross", "rsi_reversion", "macd_cross", "boll_breakout", "kdj_cross", "sar_reversal", "multi_signal"]),
    from: isoDateString,
    to: isoDateString.optional(),
    feeBps: z.number().min(0).max(500).optional(),
    slippageBps: z.number().min(0).max(500).optional(),
    initialCapital: z.number().positive().max(1e9).optional(),
    maxVolumeParticipation: z.number().positive().max(0.2).optional(),
    fastPeriod: z.number().int().positive().max(500).optional(),
    slowPeriod: z.number().int().positive().max(500).optional(),
    signalPeriod: z.number().int().positive().max(500).optional(),
    period: z.number().int().positive().max(500).optional(),
    width: z.number().positive().max(10).optional(),
    rsiPeriod: z.number().int().positive().max(500).optional(),
    oversold: z.number().min(0).max(100).optional(),
    overbought: z.number().min(0).max(100).optional(),
});
import { loadTechnicalBars } from "../../services/technical/technicalBars.js";
import { moomooEngineService } from "../../services/technical/moomooEngineService.js";

const OperandSchema = z.union([
    z.number().finite(),
    z.object({
        field: z.string().min(1).max(32).optional(),
        period: z.number().int().min(2).max(200).optional(),
        value: z.number().finite().optional(),
    }),
]);
const ConditionCardSchema = z.object({
    left: OperandSchema,
    op: z.enum(["<", "<=", ">", ">=", "crosses_above", "crosses_below"]),
    right: OperandSchema,
});
const VisualBacktestBodySchema = z.object({
    exchange: z.enum(ACTIVE_EXCHANGES).default("NSE"),
    symbol: z.string().min(1).max(20),
    name: z.string().min(1).max(80).optional(),
    from: isoDateString.optional(),
    to: isoDateString.optional(),
    entryLogic: z.enum(["ALL", "ANY"]).default("ALL"),
    exitLogic: z.enum(["ALL", "ANY"]).default("ANY"),
    entryConditions: z.array(ConditionCardSchema).min(1).max(8),
    exitConditions: z.array(ConditionCardSchema).max(8).default([]),
    stopLossPercent: z.number().positive().max(90).nullable().optional(),
    takeProfitPercent: z.number().positive().max(500).nullable().optional(),
    positionSizePercent: z.number().min(5).max(100).default(95),
    initialCapital: z.number().min(1000).max(1e8).default(100000),
    feeBps: z.number().min(0).max(500).default(210),
});

export const backtestController = {
    async run(req, res) {
        const parsed = BacktestBodySchema.safeParse(req.body);
        if (!parsed.success)
            throw new ApiError(400, `Invalid backtest request: ${parsed.error.message}`);
        const body = parsed.data;
        const toIso = body.to ?? new Date().toISOString();
        const result = await backtestService.run({ ...body, symbol: body.symbol.toUpperCase(), to: toIso });
        if (!result)
            throw new ApiError(404, `Not enough candle history for ${body.symbol} on ${body.exchange} in that range`);
        res.json({ data: result });
    },
    async runVisual(req, res) {
        const parsed = VisualBacktestBodySchema.safeParse(req.body);
        if (!parsed.success)
            throw new ApiError(400, `Invalid visual strategy request: ${parsed.error.message}`);
        const body = parsed.data;
        const symbol = body.symbol.toUpperCase();
        const toIso = body.to ?? new Date().toISOString();
        const fromIso = body.from ?? new Date(Date.now() - 400 * 86_400_000).toISOString();
        const loaded = await loadTechnicalBars(body.exchange, symbol, fromIso, toIso);
        if (!loaded.bars || loaded.bars.length < 15)
            throw new ApiError(404, `Not enough price history for ${symbol} on ${body.exchange} to simulate this strategy`);
        const result = await moomooEngineService.runVisualStrategy(loaded.bars, body);
        res.json({ data: { symbol, exchange: body.exchange, barBasis: loaded.basis, ...result } });
    },
};
