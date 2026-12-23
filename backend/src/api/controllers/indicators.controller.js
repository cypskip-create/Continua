import { z } from "zod";
import { indicatorsService } from "../../services/technical/indicatorsService.js";
import { ApiError } from "../middleware/errorHandler.js";
import { getQuery } from "../middleware/validateQuery.js";
import { ACTIVE_EXCHANGES } from "../../config/index.js";

const FormulaBodySchema = z.object({
    exchange: z.enum(ACTIVE_EXCHANGES).default("NSE"),
    formula: z.string().min(1).max(4096),
    params: z.record(z.string(), z.number().finite()).optional(),
    from: z.string().refine((v) => !Number.isNaN(Date.parse(v))).optional(),
    to: z.string().refine((v) => !Number.isNaN(Date.parse(v))).optional(),
});

function defaultRange(from, to, days = 220) {
    const toIso = to ?? new Date().toISOString();
    const fromIso = from ?? new Date(Date.now() - days * 86_400_000).toISOString();
    return { fromIso, toIso };
}

export const indicatorsController = {
    async get(req, res) {
        const { symbol } = req.params;
        const queryParams = getQuery(req);
        const { exchange, period, slow, from, to } = queryParams;
        const toIso = to ?? new Date().toISOString();
        const longestPeriod = Math.max(period ?? 0, slow ?? 0, 50);
        const lookbackCalendarDays = Math.max(180, Math.round(longestPeriod * 2.2) + 60);
        const fromIso = from ?? new Date(Date.now() - lookbackCalendarDays * 86_400_000).toISOString();
        const result = await indicatorsService.compute({ ...queryParams, exchange, symbol: symbol.toUpperCase(), from: fromIso, to: toIso });
        if (!result)
            throw new ApiError(404, `No candle data available for ${symbol} on ${exchange} in that range`);
        res.json({ data: result });
    },
    async signals(req, res) {
        const symbol = String(req.params.symbol).toUpperCase();
        const { exchange, from, to } = getQuery(req);
        const { fromIso, toIso } = defaultRange(from, to, 220);
        const result = await indicatorsService.signals(exchange, symbol, fromIso, toIso);
        if (!result)
            throw new ApiError(404, `No candle data available for ${symbol} on ${exchange} in that range`);
        res.json({ data: result });
    },
    async patterns(req, res) {
        const symbol = String(req.params.symbol).toUpperCase();
        const { exchange, from, to } = getQuery(req);
        const { fromIso, toIso } = defaultRange(from, to, 220);
        const result = await indicatorsService.patterns(exchange, symbol, fromIso, toIso);
        if (!result)
            throw new ApiError(404, `No candle data available for ${symbol} on ${exchange} in that range`);
        res.json({ data: result });
    },
    async summary(req, res) {
        const symbol = String(req.params.symbol).toUpperCase();
        const { exchange, from, to } = getQuery(req);
        const { fromIso, toIso } = defaultRange(from, to, 420);
        const result = await indicatorsService.summary(exchange, symbol, fromIso, toIso);
        if (!result)
            throw new ApiError(404, `No candle data available for ${symbol} on ${exchange} in that range`);
        res.json({ data: result });
    },
    async formula(req, res) {
        const symbol = String(req.params.symbol).toUpperCase();
        const parsed = FormulaBodySchema.safeParse(req.body);
        if (!parsed.success)
            throw new ApiError(400, `Invalid formula request: ${parsed.error.message}`);
        const { exchange, formula, params, from, to } = parsed.data;
        const { fromIso, toIso } = defaultRange(from, to, 220);
        const result = await indicatorsService.evaluateFormula(exchange, symbol, formula, params ?? {}, fromIso, toIso);
        if (!result)
            throw new ApiError(404, `No candle data available for ${symbol} on ${exchange} in that range`);
        res.json({ data: result });
    },
};
