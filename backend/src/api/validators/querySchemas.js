/**
 * Query-param validation, mirroring how ingestion validates incoming data
 * (ingestion/validators/schemas.ts) — the same discipline applied to the
 * other side of the system. A malformed query param now returns a clean
 * 400 with a specific reason instead of an ad-hoc check in each controller
 * (or, worse, silently falling through to a confusing 500).
 */
import { z } from "zod";
import { ACTIVE_EXCHANGES } from "../../config/index.js";
const isoDateString = z.string().refine((v) => !Number.isNaN(Date.parse(v)), {
    message: "must be a valid ISO 8601 date/time",
});
/** Every endpoint accepts ?exchange=, defaulting to NSE — this is what lets
 *  the same route set serve every future exchange without new routes. */
const ExchangeQuery = z.object({
    exchange: z.enum(ACTIVE_EXCHANGES).default("NSE"),
});
export const QuotesBatchQuerySchema = ExchangeQuery.extend({
    symbols: z.string().min(1, "symbols is required, e.g. ?symbols=SCOM,EQTY"),
});
export const HistoricalQuerySchema = ExchangeQuery.extend({
    interval: z.enum(["1m", "5m", "15m", "1h", "1d", "1w", "1M", "1y"]).default("1d"),
    from: isoDateString.optional(),
    to: isoDateString.optional(),
});
export const PerformanceQuerySchema = ExchangeQuery.extend({
    from: isoDateString,
    to: isoDateString.optional(),
});
export const SparklinesQuerySchema = ExchangeQuery.extend({
    symbols: z.string().min(1, "symbols is required, e.g. ?symbols=SCOM,EQTY"),
    points: z.coerce.number().int().min(2).max(90).default(20),
});
export const FinancialsQuerySchema = ExchangeQuery.extend({
    periodType: z.enum(["annual", "quarterly"]).default("annual"),
});
export const FinancialsHistoryQuerySchema = FinancialsQuerySchema.extend({
    limit: z.coerce.number().int().min(1).max(50).default(5),
});
export const MoversQuerySchema = ExchangeQuery.extend({
    limit: z.coerce.number().int().min(1).max(50).default(10),
});
export const AnnouncementsQuerySchema = ExchangeQuery.extend({
    limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const NewsQuerySchema = z.object({
    category: z.enum(["markets", "earnings", "companies", "economy", "top"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const SecurityNewsQuerySchema = ExchangeQuery.extend({
    limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const ScreenerQuerySchema = ExchangeQuery.extend({
    sector: z.string().min(1).optional(),
    search: z.string().max(60).optional(),
    preset: z.enum(["value_gems", "high_dividend", "quality_compounders", "momentum_leaders", "low_debt_defensive", "oversold_pullbacks"]).optional(),
    minPrice: z.coerce.number().nonnegative().optional(),
    maxPrice: z.coerce.number().nonnegative().optional(),
    minMarketCap: z.coerce.number().nonnegative().optional(),
    maxMarketCap: z.coerce.number().nonnegative().optional(),
    minPe: z.coerce.number().optional(),
    maxPe: z.coerce.number().optional(),
    minPb: z.coerce.number().optional(),
    maxPb: z.coerce.number().optional(),
    minRoe: z.coerce.number().optional(),
    minRoa: z.coerce.number().optional(),
    minNetMargin: z.coerce.number().optional(),
    maxDebtToEquity: z.coerce.number().optional(),
    minCurrentRatio: z.coerce.number().optional(),
    minDividendYield: z.coerce.number().optional(),
    maxDividendYield: z.coerce.number().optional(),
    minChangePercent: z.coerce.number().optional(),
    maxChangePercent: z.coerce.number().optional(),
    minVolume: z.coerce.number().nonnegative().optional(),
    minMomentum3m: z.coerce.number().optional(),
    minAfriScore: z.coerce.number().min(0).max(100).optional(),
    sortBy: z.enum(["afriScore", "changePercent", "marketCap", "dividendYield", "pe", "pb", "roe", "roa", "netMargin", "debtToEquity", "volume", "lastPrice", "priceMomentum3m"]).default("afriScore"),
    sortDirection: z.enum(["asc", "desc"]).default("desc"),
    limit: z.coerce.number().int().min(1).max(200).default(50),
});
export const IndicatorQuerySchema = ExchangeQuery.extend({
    type: z.enum([
        "SMA", "EMA", "WMA", "DEMA", "TEMA", "HMA", "VWMA", "BBI",
        "BOLL", "BBIBOLL", "BBW", "KC", "DC", "ENE", "SAR", "SUPERTREND", "IC", "ALLIGAT",
        "VWAP", "TWAP", "NINE", "GMMA", "LSMA", "TSF", "CDP", "MIKE",
        "RSI", "MACD", "KDJ", "SLOWKD", "STOCHRSI", "SRSI", "CRSI", "RMI", "CCI", "WMSR", "DMI",
        "DMA", "CR", "ADTM", "DPO", "ARBR", "DDI", "PRICEOSC", "MI", "SRMI",
        "FISHER", "ER", "EFI", "EWO", "OSC", "RCI", "SMIE", "SQUEEZE", "RVGI",
        "ROC", "MTM", "TRIX", "BIAS", "AROON", "PSY", "BOP", "CMO", "CHOP", "TSI", "AO",
        "ATR", "OBV", "MFI", "VR", "RVOL", "EMV", "WVAD", "VOSC", "VMACD", "VROC", "VRSI", "VSTD", "VOLAT",
    ]),
    period: z.coerce.number().int().positive().max(500).optional(),
    fast: z.coerce.number().int().positive().max(500).optional(),
    slow: z.coerce.number().int().positive().max(500).optional(),
    signal: z.coerce.number().int().positive().max(500).optional(),
    width: z.coerce.number().positive().max(10).optional(),
    mult: z.coerce.number().positive().max(20).optional(),
    step: z.coerce.number().positive().max(1).optional(),
    maxStep: z.coerce.number().positive().max(1).optional(),
    tenkan: z.coerce.number().int().positive().max(200).optional(),
    kijun: z.coerce.number().int().positive().max(200).optional(),
    senkouB: z.coerce.number().int().positive().max(300).optional(),
    m1: z.coerce.number().int().positive().max(50).optional(),
    m2: z.coerce.number().int().positive().max(50).optional(),
    stochPeriod: z.coerce.number().int().positive().max(200).optional(),
    adxPeriod: z.coerce.number().int().positive().max(200).optional(),
    from: isoDateString.optional(),
    to: isoDateString.optional(),
});
export const TechnicalWindowQuerySchema = ExchangeQuery.extend({
    from: isoDateString.optional(),
    to: isoDateString.optional(),
});
export { ExchangeQuery };
