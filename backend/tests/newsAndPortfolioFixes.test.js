import { describe, it, expect, vi } from "vitest";
vi.mock("../src/monitoring/logger.js", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("../src/storage/repositories/newsRepository.js", () => ({ newsRepository: { upsertRaw: vi.fn() } }));
import { parseRssXml, KENYAN_FINANCIAL_RSS_FEEDS } from "../src/ingestion/collectors/rssNewsCollector.js";
import { syncRecordedPortfolioSnapshots } from "../src/data/portfolioHistory.js";
import { publishEngineSnapshot, readEngineSnapshot } from "../src/storage/engineR2Store.js";

describe("Direct Kenyan RSS News Collector", () => {
    it("parses RSS 2.0 and Atom feeds with clean excerpts and valid URLs", () => {
        const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
          <channel>
            <item>
              <title>Safaricom M-Pesa revenue climbs 14% in H1</title>
              <link>https://www.businessdailyafrica.com/bd/markets/safaricom-h1</link>
              <description><![CDATA[<p>Safaricom posted <b>strong</b> half-year growth at the NSE.</p>]]></description>
              <pubDate>Thu, 20 Nov 2026 09:00:00 GMT</pubDate>
              <media:thumbnail url="https://cdn.example.com/scom.jpg" />
            </item>
            <item>
              <title>Invalid link item</title>
              <link>javascript:alert(1)</link>
            </item>
          </channel>
        </rss>`;
        const parsed = parseRssXml(rssXml, KENYAN_FINANCIAL_RSS_FEEDS[0]);
        expect(parsed).toHaveLength(1);
        expect(parsed[0].headline).toBe("Safaricom M-Pesa revenue climbs 14% in H1");
        expect(parsed[0].excerpt).toBe("Safaricom posted strong half-year growth at the NSE.");
        expect(parsed[0].source).toBe("business-daily");
        expect(parsed[0].imageUrl).toBe("https://cdn.example.com/scom.jpg");
        expect(parsed[0].publishedAt).toBe("2026-11-20T09:00:00.000Z");

        const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <entry>
            <title>KCB Group declares interim dividend</title>
            <link href="https://sokodirectory.com/kcb-dividend" />
            <summary>KCB shareholders approve interim payout.</summary>
            <updated>2026-11-21T08:30:00Z</updated>
          </entry>
        </feed>`;
        const atomParsed = parseRssXml(atomXml, KENYAN_FINANCIAL_RSS_FEEDS[2]);
        expect(atomParsed).toHaveLength(1);
        expect(atomParsed[0].articleUrl).toBe("https://sokodirectory.com/kcb-dividend");
        expect(atomParsed[0].source).toBe("soko-directory");
    });
});

describe("Recorded Portfolio Snapshot Sync", () => {
    it("records daily snapshots only on or after each holding created_date using real closes and live quotes", async () => {
        const inserted = [];
        const mockClient = {
            async query(sql, params) {
                if (sql.includes("FROM public.portfolios")) {
                    return {
                        rows: [
                            { symbol: "SCOM", shares: 100, avg_cost: 15, created_date: "2026-11-18" },
                            { symbol: "KCB", shares: 50, avg_cost: 30, created_date: "2026-11-19" },
                        ],
                    };
                }
                if (sql.includes("FROM public.portfolio_snapshots")) {
                    return { rows: [] };
                }
                if (sql.includes("INSERT INTO public.portfolio_snapshots")) {
                    if (sql.includes("unnest") && Array.isArray(params?.[0])) {
                        for (let i = 0; i < params[0].length; i++) {
                            inserted.push(params.map((col) => col[i]));
                        }
                    } else {
                        inserted.push(params);
                    }
                }
                return { rows: [] };
            },
            release() {},
        };
        const mockDb = {
            async connect() {
                return mockClient;
            },
            async query(sql) {
                if (sql.includes("FROM market.candles")) {
                    return {
                        rows: [
                            // Prior trading day before holding existed — used only to seed prices, NEVER backcasted!
                            { symbol: "SCOM", d: "2026-11-17", close: 15.5 },
                            { symbol: "SCOM", d: "2026-11-18", close: 16.0 },
                            { symbol: "SCOM", d: "2026-11-19", close: 16.5 },
                            { symbol: "KCB", d: "2026-11-19", close: 32.0 },
                        ],
                    };
                }
                if (sql.includes("FROM market.live_quotes")) {
                    return {
                        rows: [
                            { symbol: "SCOM", price: 17.0 },
                            { symbol: "KCB", price: 33.0 },
                        ],
                    };
                }
                return { rows: [] };
            },
        };

        await syncRecordedPortfolioSnapshots(
            mockDb,
            { sub: "user-test-sync-1" },
            new Date("2026-11-20T12:00:00Z"),
        );

        expect(inserted).toHaveLength(3);
        // 2026-11-18: only SCOM existed -> 100 * 16 = 1600, cost = 1500
        expect(inserted[0]).toEqual(["user-test-sync-1", 1600, 1500, 100, 6.67, "2026-11-18"]);
        // 2026-11-19: SCOM + KCB -> 1650 + 1600 = 3250, cost = 1500 + 1500 = 3000
        expect(inserted[1]).toEqual(["user-test-sync-1", 3250, 3000, 250, 8.33, "2026-11-19"]);
        // 2026-11-20 (today): live quotes -> 1700 + 1650 = 3350, cost = 3000
        expect(inserted[2]).toEqual(["user-test-sync-1", 3350, 3000, 350, 11.67, "2026-11-20"]);
    });

    it("syncAllRecordedPortfolioSnapshots syncs active owners automatically for scheduled maintenance", async () => {
        const { syncAllRecordedPortfolioSnapshots, clearSnapshotSyncCooldown } = await import("../src/data/portfolioHistory.js");
        clearSnapshotSyncCooldown("user-auto-sync-2");
        let syncedOwner = null;
        const mockClient = {
            async query(sql, params) {
                if (sql.includes("FROM public.portfolios")) {
                    syncedOwner = params?.[0] ?? null;
                    return { rows: [] };
                }
                return { rows: [] };
            },
            release() {},
        };
        const mockDb = {
            async connect() { return mockClient; },
            async query(sql) {
                if (sql.includes("SELECT DISTINCT user_id")) {
                    return { rows: [{ user_id: "user-auto-sync-2" }] };
                }
                return { rows: [] };
            },
        };
        const res = await syncAllRecordedPortfolioSnapshots(mockDb, new Date("2026-12-06T12:00:00Z"));
        expect(res).toEqual({ owners: 1, synced: 1 });
        expect(syncedOwner).toBe("user-auto-sync-2");
    });
});

describe("Automatic Engine R2 Snapshot Store", () => {
    it("caches processed Engine snapshots in memory and degrades gracefully when R2 keys are absent", async () => {
        const payload = { advancing: 25, declining: 12, unchanged: 4 };
        const res = await publishEngineSnapshot("test-market-intel-NSE", payload);
        expect(res.key).toBe("processed/engine/test-market-intel-NSE.json.gz");
        const loaded = await readEngineSnapshot("test-market-intel-NSE", 60_000);
        expect(loaded).toEqual(payload);
    });
});
