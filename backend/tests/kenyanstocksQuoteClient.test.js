import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    decodeNuxtData,
    mapKenyanStocksQuote,
    KenyanStocksClient,
    clearKenyanStocksCache,
    toKenyanStocksSlug,
    fromKenyanStocksSymbol,
} from "../src/adapters/kenyanstocks/kenyanstocksQuoteClient.js";
import { mapQuote } from "../src/adapters/nse/nseMapper.js";
import { QuoteSchema } from "../src/ingestion/validators/schemas.js";

describe("KenyanStocksClient", () => {
    beforeEach(() => {
        clearKenyanStocksCache();
    });

    it("maps canonical NSE symbols to/from KenyanStocks slugs", () => {
        expect(toKenyanStocksSlug("DTB")).toBe("DTK");
        expect(toKenyanStocksSlug("STANBIC")).toBe("SBIC");
        expect(toKenyanStocksSlug("HFCB")).toBe("HFCK");
        expect(fromKenyanStocksSymbol("DTK")).toBe("DTB");
        expect(fromKenyanStocksSymbol("SBIC")).toBe("STANBIC");
        expect(fromKenyanStocksSymbol("HFCK")).toBe("HFCB");
        expect(fromKenyanStocksSymbol("SCOM")).toBe("SCOM");
    });

    it("decodes Nuxt 3 devalue flat-index arrays including ShallowReactive wrappers", () => {
        const payload = JSON.stringify([
            ["ShallowReactive", 1],
            { data: 2 },
            ["ShallowReactive", 3],
            { "/data/stocks/v1/all": 4 },
            { data: 5 },
            [6],
            { symbol: 7, close: 8, previous_price: 9 },
            "SCOM",
            32.85,
            33.3,
        ]);
        const decoded = decodeNuxtData(payload);
        expect(decoded.data["/data/stocks/v1/all"].data).toEqual([
            { symbol: "SCOM", close: 32.85, previous_price: 33.3 },
        ]);
    });

    it("maps KenyanStocks quote rows into QuoteSchema-valid canonical quotes", () => {
        const raw = mapKenyanStocksQuote({
            symbol: "DTK",
            company_name: "Diamond Trust Bank",
            close: 78.5,
            previous_price: 80.0,
            high: 81.0,
            low: 77.5,
            volume: 120500,
            shares_issued: 279602220,
            trading_status: "xd",
            close_date: "2026-12-15",
        }, undefined, new Date("2026-12-15T14:00:00.000Z"));
        expect(raw.Symbol).toBe("DTB");
        expect(raw.LastTradedPrice).toBe(78.5);
        expect(raw.PrevClose).toBe(80);
        expect(raw.Change).toBe(-1.5);
        expect(raw.ChangePct).toBeCloseTo(-1.875, 1);
        expect(raw.TradingStatus).toBe("ACTIVE");
        expect(raw.MarketCapMn).toBeCloseTo(21948.77, 1);

        const mapped = mapQuote(raw);
        const parsed = QuoteSchema.safeParse(mapped);
        expect(parsed.success).toBe(true);
    });

    it("fetches and parses quotes, securities, and daily OHLCV candles from SSR HTML", async () => {
        const stocksNuxt = JSON.stringify([
            ["ShallowReactive", 1],
            { data: 2 },
            ["ShallowReactive", 3],
            { "/data/stocks/v1/all": 4 },
            { data: 5 },
            [6],
            {
                symbol: 7, company_name: 8, isin_code: 9, close: 10, previous_price: 11,
                high: 12, low: 13, volume: 14, shares_issued: 15, close_date: 16,
                trading_status: 17, sector: 18,
            },
            "ABSA", "ABSA Bank Kenya", "KE0000000067", 30.3, 31.0, 32.0, 30.0, 211474,
            5431536000, "2026-12-15", "", { name: 19 }, "Banking",
        ]);
        const detailNuxt = JSON.stringify([
            ["ShallowReactive", 1],
            { data: 2 },
            ["ShallowReactive", 3],
            { "/data/web/v1/symbols/ABSA/nse": 4 },
            { data: 5 },
            { company_details: 6, historical_data: 7 },
            { name: 8, description: 9 },
            [10],
            "ABSA Bank Kenya PLC",
            "Leading commercial bank in Kenya.",
            { date: 11, open: 12, high: 13, low: 14, close: 15, volume: 16 },
            "2026-12-15", 31.0, 32.0, 30.0, 30.3, 211474,
        ]);
        const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
            const u = String(url);
            if (u.endsWith("/stocks")) {
                return new Response(`<html><script id="__NUXT_DATA__">${stocksNuxt}</script></html>`, { status: 200 });
            }
            return new Response(`<html><script id="__NUXT_DATA__">${detailNuxt}</script></html>`, { status: 200 });
        });
        try {
            const client = new KenyanStocksClient();
            const quotes = await client.fetchQuotes(["ABSA"]);
            expect(quotes).toHaveLength(1);
            expect(quotes[0].LastTradedPrice).toBe(30.3);
            expect(quotes[0].Change).toBe(-0.7);

            const securities = await client.fetchSecurities();
            expect(securities[0].CompanyName).toBe("ABSA Bank Kenya");
            expect(securities[0].Sector).toBe("Banking");

            const candles = await client.fetchCandles("ABSA", "1D", "2026-12-01", "2026-12-15");
            expect(candles).toHaveLength(1);
            expect(candles[0].C).toBe(30.3);
            expect(candles[0].V).toBe(211474);

            const profile = await client.fetchCompanyProfile("ABSA");
            expect(profile?.Description).toContain("commercial bank");
        } finally {
            spy.mockRestore();
        }
    });
});
