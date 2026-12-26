import { candlesRepository } from "../../storage/repositories/candlesRepository.js";
import { dailyCloseHistory } from "../../api/routes/priceHistory.routes.js";

function toIsoDate(value, fallbackOffsetDays = 0) {
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
        return value.slice(0, 10);
    }
    const ms = value ? Date.parse(value) : NaN;
    if (Number.isFinite(ms)) {
        return new Date(ms).toISOString().slice(0, 10);
    }
    const now = new Date();
    const clamped = new Date(now.getTime() + fallbackOffsetDays * 86_400_000);
    return clamped.toISOString().slice(0, 10);
}

/**
 * Loads daily price bars for technical indicators, signals, rating summary,
 * cost distribution, capital flow, and backtesting.
 *
 * Uses canonical full-OHLCV candles first; when an NSE security has fewer than
 * 20 canonical OHLC candles in the window (common when publisher feeds supply
 * observed daily closes), seamlessly supplements with verified observed daily
 * closes from `dailyCloseHistory` while preserving strict provenance (`basis`).
 */
export async function loadTechnicalBars(exchange, symbol, from, to) {
    const securityId = `${exchange}:${symbol}`;
    const candles = await candlesRepository.getCandles(securityId, "1d", from, to);
    if (candles.length >= 20) {
        return { bars: candles, basis: "ohlc_candles" };
    }

    const today = toIsoDate(null, 0);
    const rawTo = toIsoDate(to, 0);
    const toDate = rawTo > today ? today : rawTo;
    const rawFrom = toIsoDate(from, -365);
    const fromDate = rawFrom > toDate
        ? new Date(Date.parse(`${toDate}T00:00:00.000Z`) - 365 * 86_400_000).toISOString().slice(0, 10)
        : rawFrom;

    let closes = [];
    try {
        closes = await dailyCloseHistory(securityId, fromDate, toDate);
    } catch {
        closes = [];
    }

    if (!Array.isArray(closes) || closes.length === 0) {
        return { bars: candles, basis: "ohlc_candles" };
    }

    const byDate = new Map();
    for (const row of closes) {
        const d = typeof row?.date === "string" ? row.date.slice(0, 10) : null;
        const close = Number(row?.close);
        if (!d || !Number.isFinite(close) || close <= 0) continue;
        const rawVol = Number(row?.volume);
        const volume = Number.isFinite(rawVol) && rawVol > 0 ? rawVol : 0;
        const existing = byDate.get(d);
        if (!existing || (existing.volume === 0 && volume > 0)) {
            byDate.set(d, {
                timestamp: `${d}T00:00:00.000Z`,
                open: close,
                high: close,
                low: close,
                close,
                volume,
                ...(typeof row?.sourceUrl === "string" ? { sourceUrl: row.sourceUrl } : {}),
            });
        }
    }

    // Real full-OHLC candles always win over close-only rows on the same date.
    for (const c of candles) {
        const d = typeof c?.timestamp === "string" ? c.timestamp.slice(0, 10) : null;
        if (!d) continue;
        byDate.set(d, c);
    }

    const bars = [...byDate.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([, bar]) => bar);

    const basis = candles.length > 0 ? "mixed_ohlc_and_daily_close" : "daily_close_only";
    return { bars, basis };
}
