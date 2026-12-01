import { beforeEach, describe, expect, it, vi } from "vitest";

const getCandles = vi.fn();
const dailyCloseHistory = vi.fn();

vi.mock("../src/storage/repositories/candlesRepository.js", () => ({
    candlesRepository: { getCandles },
}));
vi.mock("../src/api/routes/priceHistory.routes.js", () => ({
    dailyCloseHistory,
}));

describe("loadTechnicalBars observed daily close fallback", () => {
    beforeEach(() => {
        getCandles.mockReset();
        dailyCloseHistory.mockReset();
    });

    it("falls back to verified observed daily closes when full OHLC candles are unavailable", async () => {
        getCandles.mockResolvedValue([]);
        dailyCloseHistory.mockResolvedValue([
            { date: "2026-10-20", close: 32.5, volume: 1200000 },
            { date: "2026-10-21", close: 33.1, volume: 1500000 },
            { date: "2026-10-22", close: 34.8, volume: 2100000 },
        ]);
        const { loadTechnicalBars } = await import("../src/services/technical/technicalBars.js");
        const res = await loadTechnicalBars("NSE", "SCOM", "2026-01-01", "2026-10-23");
        expect(res.basis).toBe("daily_close_only");
        expect(res.bars).toHaveLength(3);
        expect(res.bars[2]).toEqual({
            timestamp: "2026-10-22T00:00:00.000Z",
            open: 34.8,
            high: 34.8,
            low: 34.8,
            close: 34.8,
            volume: 2100000,
        });
    });

    it("prefers canonical OHLC candles over close-only observations on the same date", async () => {
        const ohlc = {
            timestamp: "2026-10-21T00:00:00.000Z",
            open: 32.8,
            high: 33.5,
            low: 32.6,
            close: 33.1,
            volume: 1500000,
        };
        getCandles.mockResolvedValue([ohlc]);
        dailyCloseHistory.mockResolvedValue([
            { date: "2026-10-20", close: 32.5, volume: 900000 },
            { date: "2026-10-21", close: 33.1, volume: 0 },
        ]);
        const { loadTechnicalBars } = await import("../src/services/technical/technicalBars.js");
        const res = await loadTechnicalBars("NSE", "SCOM", "2026-01-01", "2026-10-23");
        expect(res.basis).toBe("mixed_ohlc_and_daily_close");
        expect(res.bars).toHaveLength(2);
        expect(res.bars[1]).toEqual(ohlc);
    });
});
