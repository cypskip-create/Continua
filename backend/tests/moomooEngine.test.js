import { describe, expect, it } from "vitest";
process.env.DATABASE_URL ??= "postgres://user:pass@localhost:5432/continua_test";
process.env.LOG_LEVEL ??= "fatal";

const { moomooEngineService } = await import("../src/services/technical/moomooEngineService.js");
const { screeningService } = await import("../src/services/screening/screeningService.js");
const { analyseMarket } = await import("../src/services/research/marketIntelligence.js");
const { parseAfxSecurityProfile } = await import("../src/adapters/afx/afxRawParser.js");

function makeCandles(n = 75) {
    const start = Date.parse("2025-01-02T00:00:00.000Z");
    let price = 25;
    return Array.from({ length: n }, (_, i) => {
        const delta = (i % 12) < 7 ? 0.3 : -0.22;
        const open = Number(price.toFixed(2));
        const close = Number(Math.max(1, price + delta).toFixed(2));
        const high = Number((Math.max(open, close) + 0.4).toFixed(2));
        const low = Number(Math.max(0.5, Math.min(open, close) - 0.3).toFixed(2));
        price = close;
        return {
            timestamp: new Date(start + i * 86_400_000).toISOString(),
            open,
            high,
            low,
            close,
            volume: 150_000 + (i % 5) * 20_000,
        };
    });
}

describe("Moomoo reverse-engineered backend engine bridge", () => {
    const candles = makeCandles(75);

    it("computes Moomoo extra indicators (BOLL, KDJ, ATR, IC, NINE) via Python worker", async () => {
        const boll = await moomooEngineService.computeIndicator(candles, "BOLL", { period: 20, width: 2 });
        expect(boll.values.upper).toHaveLength(75);
        expect(boll.latest.middle).toBeGreaterThan(0);

        const kdj = await moomooEngineService.computeIndicator(candles, "KDJ", { period: 9 });
        expect(kdj.values.k).toHaveLength(75);
        expect(typeof kdj.latest.k).toBe("number");

        const nine = await moomooEngineService.computeIndicator(candles, "NINE", {});
        expect(nine.values.upCount).toHaveLength(75);
    }, 20_000);

    it("evaluates safe MyLang formula scripts and rejects unsafe expressions", async () => {
        const res = await moomooEngineService.evaluateFormula(
            candles,
            "FAST := EMA(CLOSE, 5); SLOW : EMA(CLOSE, 12); SPREAD : FAST - SLOW, COLORSTICK;",
        );
        expect(res.engine).toBe("continua-mylang-v1");
        expect(res.outputs.map((o) => o.name)).toEqual(["SLOW", "SPREAD"]);
        await expect(moomooEngineService.evaluateFormula(candles, "__import__('os')")).rejects.toThrow();
    });

    it("detects 26 Quant signals, chart patterns, technical summary, chips, and capital flow", async () => {
        const signals = await moomooEngineService.detectSignals(candles);
        expect(Object.keys(signals.signals)).toHaveLength(26);

        const summary = await moomooEngineService.technicalSummary(candles);
        expect(["Strong Buy", "Buy", "Neutral", "Sell", "Strong Sell"]).toContain(summary.rating);

        const chips = await moomooEngineService.chipDistribution(candles);
        expect(chips.available).toBe(true);
        expect(chips.profitRatio).toBeGreaterThanOrEqual(0);

        const flow = await moomooEngineService.capitalFlow(candles);
        expect(flow.available).toBe(true);
        expect(flow.summary.d20.sessions).toBe(20);
    }, 20_000);

    it("exposes Moomoo screener presets, AI market monitor anomalies, and extended AFX profile fields", () => {
        const presets = screeningService.listPresets();
        expect(presets.length).toBeGreaterThanOrEqual(6);
        expect(presets.map((p) => p.id)).toContain("high_dividend");

        const intel = analyseMarket([
            { symbol: "SCOM", sector: "Telecom", changePercent: 7.4, marketCap: 700_000, lastPrice: 20, previousClose: 18.6, open: 19.2, high: 20.5, low: 19.0, volume: 3_000_000, avgVolume20d: 1_000_000, week52High: 20.0 },
            { symbol: "EQTY", sector: "Banking", changePercent: -1.5, marketCap: 150_000, lastPrice: 42, previousClose: 42.64 },
        ]);
        expect(intel.breadth.advanceDeclineDiff).toBe(0);
        expect(intel.monitor[0].signal).toBe("Large session move");
        expect(intel.anomalies[0].signals.map((s) => s.code)).toContain("VOLUME_SURGE");

        const profile = parseAfxSecurityProfile(
            `<html><head><title>EQTY - Equity Group Holdings</title></head><body><table>
            <tr><td>Price/Book Ratio</td><td>0.85</td></tr>
            <tr><td>52-Week High</td><td>KES 51.00</td></tr>
            <tr><td>52-Week Low</td><td>KES 34.50</td></tr>
            <tr><td>Year-to-Date</td><td>14.2%</td></tr>
            </table></body></html>`,
            "EQTY",
        );
        expect(profile.pbRatio).toBe(0.85);
        expect(profile.week52High).toBe(51);
        expect(profile.week52Low).toBe(34.5);
        expect(profile.ytdChangePct).toBe(14.2);
    });
});
