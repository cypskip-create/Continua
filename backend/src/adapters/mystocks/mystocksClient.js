/**
 * INseClient backed by live.mystocks.co.ke's own internal JSON quote
 * endpoint — NOT the rendered HTML page, which loads the price
 * asynchronously via JS after page load (confirmed 2026-09-10: a plain
 * fetch of https://live.mystocks.co.ke/stock={TICKER} returns only the
 * page shell; the actual price data comes from a follow-up XHR).
 *
 * The real endpoint, found via browser DevTools Network tab:
 *   GET https://live.mystocks.co.ke/x/f{unixSeconds}-{TICKER}
 *   Accept: application/json
 *   Referer: https://live.mystocks.co.ke/stock={TICKER}
 *
 * The `f{unixSeconds}` prefix is a cache-buster, not an auth token —
 * confirmed by calling it from a clean shell with `Math.floor(Date.now()/1000)`
 * and getting back a fresh, current quote (verified live against real
 * COOP prices, 2026-09-10 — see conversation/ops notes, not fabricated).
 *
 * Response shape (verified against two real, timestamped COOP snapshots
 * ~6 minutes apart, cross-checked against the labelled fields visible on
 * the rendered page for a different ticker, NSE the exchange itself):
 *   {
 *     "reload": 0, "stamp": 1789023548, "track": 65491815,
 *     "time": "9:59 AM EAT", "update": 30, "klass": "c1", "market": "open",
 *     "data": [
 *       "37.60",        // [0]  Last traded price
 *       "0.25 (0.66%)", // [1]  |Change| (|%|) — UNSIGNED. Sign must be
 *                       //      derived from Last vs PrevClose, NOT parsed
 *                       //      from this string, since "klass" does not
 *                       //      reliably encode direction (both an up and
 *                       //      a down sample observed the same "c1").
 *       "37.85",        // [2]  Previous close
 *       "37.60",        // [3]  duplicate of [0] in every sample seen —
 *                       //      unclear purpose, ignored
 *       "37.70",        // [4]  Open (constant across same-day samples)
 *       "37.95",        // [5]  Day high (constant across same-day samples
 *                       //      taken minutes apart — matches "High" label
 *                       //      on the rendered page for a cross-checked
 *                       //      ticker)
 *       "37.50",        // [6]  Day low (same reasoning as High)
 *       "516,703",      // [7]  Volume (comma-grouped integer, shares)
 *       "19.60M",       // [8]  Turnover (abbreviated currency string)
 *       "135",          // [9]  Deals
 *       "222.66B",      // [10] Market cap (abbreviated currency string,
 *                       //      stable across minutes — not used here,
 *                       //      left for a future fundamentals pass)
 *       "9:59 AM EAT",  // [11] Time-of-quote, duplicate of top-level "time"
 *       "37.60",        // [12] Bid
 *       "37.70",        // [13] Ask
 *       "1,200",        // [14] Bid size
 *       "3,567",        // [15] Ask size
 *       "114,973",      // [16] unclear — not used
 *       "978,217"       // [17] unclear — not used
 *     ]
 *   }
 *
 * Only [0], [2], [4], [5], [6], [7] are used below — the fields this
 * client is confident about. [16]/[17] are passed through as unknown
 * rather than guessed at, per this project's no-fabrication rule.
 *
 * VERIFICATION STATUS: confirmed against 2 real tickers (COOP, NSE) at
 * time of writing. The array-index mapping is inferred from those
 * samples, not from any published schema (there isn't one — this is an
 * undocumented internal endpoint of a third-party site). If a future
 * quote looks structurally odd (e.g. Open/High/Low suddenly differing
 * wildly from Last), re-verify against the rendered page for that ticker
 * before trusting it.
 */
import { logger } from "../../monitoring/logger.js";
import { KNOWN_NSE_SYMBOLS } from "../nse/knownSymbols.js";
import { AfxClient } from "../afx/afxClient.js";
import { KenyanStocksClient } from "../kenyanstocks/kenyanstocksQuoteClient.js";
const afxFallback = new AfxClient();
const kenyanstocksFallback = new KenyanStocksClient();
let mystocksCircuitOpenUntil = 0;
const MYSTOCKS_CIRCUIT_OPEN_MS = 10 * 60_000;
const BASE_URL = "https://live.mystocks.co.ke";
const USER_AGENT = "Mozilla/5.0 (compatible; ContinuaBot/1.0; +https://github.com/cypskip-create/Continua)";
/**
 * Our canonical ticker (used throughout this codebase's mock data,
 * screener, and UI) doesn't always match mystocks.co.ke's own URL slug
 * for the same company. Only add entries here when they differ —
 * everything else uses the canonical symbol as-is.
 */
const SYMBOL_TO_MYSTOCKS_SLUG = {
    DTB: "DTK", // Diamond Trust Bank Kenya
    STANBIC: "SBIC", // Stanbic Holdings
    HFCB: "HFCK", // HF Group PLC
};
function toSlug(symbol) {
    return SYMBOL_TO_MYSTOCKS_SLUG[symbol] ?? symbol;
}
function parseNumber(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const value = Number(raw.replace(/,/g, ''));
    return Number.isFinite(value) ? value : null;
}
/** Reported abbreviated currency amount, converted to the raw contract's millions. */
export function parseMarketCapMillions(raw) {
    if (typeof raw !== 'string') return undefined;
    const match = raw.replace(/,/g, '').trim().match(/^(\d+(?:\.\d+)?)\s*([KMBT])?$/i);
    if (!match) return undefined;
    const units = {K:1e3,M:1e6,B:1e9,T:1e12};
    const amount = Number(match[1]) * (units[match[2]?.toUpperCase()] ?? 1);
    return Number.isFinite(amount) && amount > 0 ? amount / 1e6 : undefined;
}
/** Per-symbol cache so a burst of fetchQuotes() calls close together
 *  (e.g. priceWorker's poll interval) doesn't hammer the endpoint more
 *  than the site's own "update" cadence (30s, per observed responses). */
const CACHE_TTL_MS = 30_000;
const STALE_FALLBACK_TTL_MS = 5 * 60_000;
const quoteCache = new Map();
const inFlightQuotes = new Map();
const chartSessionCache = new Map();
const CHART_SESSION_TTL_MS = 20 * 60_000;
const CHART_EPOCH_OFFSET_DAYS = 719_162; // ChartDirector day 1 -> Unix epoch
async function fetchWithRetry(url, init, retries = 1) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const res = await fetch(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(15_000) });
            if (res.ok || (res.status < 500 && res.status !== 429) || attempt === retries)
                return res;
            await new Promise((r) => setTimeout(r, 250 * (attempt + 1) + Math.floor(Math.random() * 150)));
        }
        catch (err) {
            lastErr = err;
            if (attempt === retries) throw err;
            await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        }
    }
    throw lastErr;
}
async function getChartSession(slug) {
    const cached = chartSessionCache.get(slug);
    if (cached && Date.now() - cached.fetchedAt < CHART_SESSION_TTL_MS)
        return cached.token;
    try {
        const res = await fetchWithRetry(`${BASE_URL}/stock=${slug}?historical`, {
            headers: { Accept: "text/html", "User-Agent": USER_AGENT },
            signal: AbortSignal.timeout(20_000),
        }, 2);
        if (!res.ok)
            return null;
        const html = await res.text();
        const token = /MSPGSID=["']([^"']+)/.exec(html)?.[1] ?? null;
        if (token)
            chartSessionCache.set(slug, { token, fetchedAt: Date.now() });
        return token;
    }
    catch (err) {
        logger.warn({ slug, err: err instanceof Error ? err.message : err }, "MyStocksClient: history session failed");
        return null;
    }
}
async function fetchDailyHistory(symbol, from, to, retried = false) {
    const slug = toSlug(symbol);
    const token = await getChartSession(slug);
    if (!token)
        return [];
    const requestedDays = Math.max(30, Math.ceil((Date.parse(to) - Date.parse(from)) / 86_400_000));
    const range = requestedDays <= 360 ? 360 : requestedDays <= 720 ? 720 : requestedDays <= 1080 ? 1080 : requestedDays <= 1800 ? 1800 : 3600;
    const url = `${BASE_URL}/graphs/chart/${slug}?mspgsid=${encodeURIComponent(token)};r=${range};f=d;t=avg;v=ovr;id=${Date.now()};w=600`;
    try {
        const res = await fetchWithRetry(url, {
            headers: { Accept: "text/html", Referer: `${BASE_URL}/stock=${slug}?historical`, "User-Agent": USER_AGENT, "X-MSL-Chart": token },
            signal: AbortSignal.timeout(20_000),
        }, 2);
        if (!res.ok)
            return [];
        const html = await res.text();
        const encoded = /<div id=['"]?myStocksChart_JS['"]?[^>]*>([\s\S]*?)<\/div>/i.exec(html)?.[1];
        if (!encoded) {
            if (!retried) {
                chartSessionCache.delete(slug);
                return fetchDailyHistory(symbol, from, to, true);
            }
            return [];
        }
        const model = JSON.parse(encoded);
        const rawChart = model.charts?.[0];
        const chart = (rawChart && typeof rawChart.c === "object" && rawChart.c) ? rawChart.c : rawChart;
        const labels = chart?.axes?.[0]?.labels ?? {};
        const priceLayer = chart?.layers?.find((layer) => layer.id === 0) ?? chart?.layers?.find((layer) => layer.id === 1);
        const closes = priceLayer?.dataSets?.find((set) => Array.isArray(set.data))?.data ?? [];
        return closes.flatMap((close, index) => {
            const chartSeconds = labels[String(index)]?.[1];
            if (close == null || !Number.isFinite(close) || !chartSeconds)
                return [];
            const barTime = new Date((chartSeconds / 86_400 - CHART_EPOCH_OFFSET_DAYS) * 86_400_000).toISOString();
            if (barTime < from || barTime > to)
                return [];
            return [{ Symbol: symbol.toUpperCase(), Interval: "1D", BarTime: barTime, O: close, H: close, L: close, C: close, V: 0 }];
        });
    }
    catch (err) {
        chartSessionCache.delete(slug);
        logger.warn({ symbol, err: err instanceof Error ? err.message : err }, "MyStocksClient: history fetch failed");
        return [];
    }
}
async function fetchOneQuote(symbol) {
    const cached = quoteCache.get(symbol);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS)
        return cached.quote;
    if (inFlightQuotes.has(symbol))
        return inFlightQuotes.get(symbol);
    const job = (async () => {
        const slug = toSlug(symbol);
        const cacheBuster = Math.floor(Date.now() / 1000);
        const url = `${BASE_URL}/x/f${cacheBuster}-${slug}`;
        const staleFallback = () => (cached && Date.now() - cached.fetchedAt < STALE_FALLBACK_TTL_MS ? cached.quote : null);
        let res;
        try {
            res = await fetchWithRetry(url, {
                headers: {
                    Accept: "application/json",
                    Referer: `${BASE_URL}/stock=${slug}`,
                    "User-Agent": USER_AGENT,
                },
                signal: AbortSignal.timeout(5_000),
            }, 1);
        }
        catch (err) {
            logger.warn({ symbol, err: err instanceof Error ? err.message : err }, "MyStocksClient: fetch failed");
            return { quote: staleFallback(), transportFailed: true };
        }
        if (!res.ok) {
            logger.warn({ symbol, status: res.status }, "MyStocksClient: non-OK response");
            return { quote: staleFallback(), transportFailed: res.status >= 500 || res.status === 403 || res.status === 429 };
        }
        let parsed;
        try {
            parsed = (await res.json());
        }
        catch {
            logger.warn({ symbol }, "MyStocksClient: response wasn't valid JSON");
            return staleFallback();
        }
        const d = parsed.data;
        if (!Array.isArray(d) || d.length < 8) {
            logger.warn({ symbol, data: d }, "MyStocksClient: unexpected data shape");
            return null;
        }
        const last = parseNumber(d[0]);
        const prevClose = parseNumber(d[2]);
        const open = parseNumber(d[4]);
        const high = parseNumber(d[5]);
        const low = parseNumber(d[6]);
        const volume = parseNumber(d[7]);
        if (![last,prevClose,open,high,low].every(v => v !== null && v > 0)
            || volume === null || !Number.isSafeInteger(volume) || volume < 0
            || high < Math.max(open,low,last) || low > Math.min(open,last)
            || !Number.isFinite(parsed.stamp) || parsed.stamp <= 0 || parsed.stamp * 1000 > Date.now()+60000) {
            logger.warn({symbol}, 'MyStocksClient: incomplete or inconsistent observed quote; withholding update');
            return null;
        }
        const change = prevClose ? last - prevClose : 0;
        const changePct = prevClose ? (change / prevClose) * 100 : 0;
        const bid = parseNumber(d[12]);
        const ask = parseNumber(d[13]);
        const bidSize = parseNumber(d[14]);
        const askSize = parseNumber(d[15]);
        const deals = parseNumber(d[9]);
        const turnoverMn = parseMarketCapMillions(d[8]);
        const amplitudePct = prevClose > 0 ? Math.round(((high - low) / prevClose) * 10000) / 100 : undefined;
        const bidAskRatio = bidSize != null && askSize != null && (bidSize + askSize) > 0
            ? Math.round(((bidSize - askSize) / (bidSize + askSize)) * 10000) / 100
            : undefined;
        const quote = {
            Symbol: symbol,
            LastTradedPrice: last,
            Open: open,
            High: high,
            Low: low,
            PrevClose: prevClose,
            Change: Math.round(change * 100) / 100,
            ChangePct: Math.round(changePct * 100) / 100,
            Volume: volume,
            MarketCapMn: parseMarketCapMillions(d[10]),
            ...(turnoverMn !== undefined ? { TurnoverMn: turnoverMn } : {}),
            ...(deals !== null && Number.isSafeInteger(deals) && deals >= 0 ? { Deals: deals } : {}),
            ...(bid !== null && bid > 0 ? { Bid: bid } : {}),
            ...(ask !== null && ask > 0 ? { Ask: ask } : {}),
            ...(bidSize !== null && Number.isSafeInteger(bidSize) && bidSize >= 0 ? { BidSize: bidSize } : {}),
            ...(askSize !== null && Number.isSafeInteger(askSize) && askSize >= 0 ? { AskSize: askSize } : {}),
            ...(amplitudePct !== undefined ? { AmplitudePct: amplitudePct } : {}),
            ...(bidAskRatio !== undefined ? { BidAskRatio: bidAskRatio } : {}),
            Currency: "KES",
            TradingStatus: "ACTIVE",
            EventTimestamp: new Date(parsed.stamp * 1000).toISOString(),
        };
        quoteCache.set(symbol, { quote, fetchedAt: Date.now() });
        return quote;
    })();
    inFlightQuotes.set(symbol, job);
    try {
        return await job;
    }
    finally {
        inFlightQuotes.delete(symbol);
    }
}
export class MyStocksClient {
    async fetchSecurities() {
        const bySymbol = new Map();
        try {
            const ksRows = await kenyanstocksFallback.fetchSecurities();
            for (const row of ksRows) {
                if (row?.Symbol) bySymbol.set(row.Symbol.toUpperCase(), row);
            }
        }
        catch (err) {
            logger.warn({ err: err instanceof Error ? err.message : err }, "MyStocksClient: KenyanStocks securities lookup failed");
        }
        for (const symbol of KNOWN_NSE_SYMBOLS) {
            if (!bySymbol.has(symbol)) {
                bySymbol.set(symbol, {
                    Symbol: symbol,
                    ISIN: "",
                    CompanyName: symbol,
                    Sector: "Unknown",
                    Industry: "Unknown",
                    ListingDate: "1990-01-01",
                    TradingStatus: "ACTIVE",
                });
            }
        }
        return [...bySymbol.values()];
    }
    async fetchQuotes(symbols) {
        const targets = symbols.length ? symbols : KNOWN_NSE_SYMBOLS;
        const results = [];
        const fetchedSymbols = new Set();
        const now = Date.now();
        // When live.mystocks.co.ke is reachable, fetch in polite batches of 5.
        // If a full batch fails at the transport level (e.g. Render datacenter IP
        // blocked/timed out), trip a 10-minute circuit breaker immediately and fall
        // straight through to KenyanStocks' single-request /stocks feed so quotes
        // stay live in <500ms instead of timing out across 69 tickers.
        if (now >= mystocksCircuitOpenUntil) {
            const CONCURRENCY = 5;
            for (let i = 0; i < targets.length; i += CONCURRENCY) {
                const batch = targets.slice(i, i + CONCURRENCY);
                const batchResults = await Promise.all(batch.map((symbol) => fetchOneQuote(symbol)));
                let transportFailures = 0;
                let batchHits = 0;
                for (const rawRes of batchResults) {
                    const q = rawRes && typeof rawRes === "object" && "transportFailed" in rawRes ? rawRes.quote : rawRes;
                    if (rawRes && typeof rawRes === "object" && rawRes.transportFailed) {
                        transportFailures++;
                    }
                    if (q) {
                        results.push(q);
                        fetchedSymbols.add(q.Symbol.toUpperCase());
                        batchHits++;
                    }
                }
                if (batchHits === 0 && transportFailures === batch.length && batch.length > 0) {
                    mystocksCircuitOpenUntil = Date.now() + MYSTOCKS_CIRCUIT_OPEN_MS;
                    logger.warn({ failedBatchSize: batch.length }, "MyStocksClient: upstream unreachable; opening 10m circuit breaker and using KenyanStocks fallback");
                    break;
                }
            }
        }
        // Fast single-request fallback via KenyanStocks SSR /stocks (covers all 56 active NSE listings).
        let missing = targets.filter((s) => !fetchedSymbols.has(s.toUpperCase()));
        if (missing.length > 0) {
            try {
                const ksQuotes = await kenyanstocksFallback.fetchQuotes(missing);
                for (const q of ksQuotes) {
                    if (q && !fetchedSymbols.has(q.Symbol.toUpperCase())) {
                        results.push(q);
                        fetchedSymbols.add(q.Symbol.toUpperCase());
                    }
                }
            }
            catch (err) {
                logger.warn({ err: err instanceof Error ? err.message : err, missingCount: missing.length }, "MyStocksClient: KenyanStocks fallback quotes failed");
            }
        }
        // Secondary fallback to AFX for any remaining missing tickers (bounded).
        missing = targets.filter((s) => !fetchedSymbols.has(s.toUpperCase()));
        if (missing.length > 0 && missing.length <= 15 && now >= mystocksCircuitOpenUntil) {
            try {
                const fallbackQuotes = await afxFallback.fetchQuotes(missing);
                for (const q of fallbackQuotes) {
                    if (q && !fetchedSymbols.has(q.Symbol.toUpperCase())) {
                        results.push(q);
                        fetchedSymbols.add(q.Symbol.toUpperCase());
                    }
                }
            }
            catch (err) {
                logger.warn({ err: err instanceof Error ? err.message : err, missingCount: missing.length }, "MyStocksClient: AFX fallback quotes failed");
            }
        }
        return results;
    }
    // Daily history tries KenyanStocks (real OHLCV up to 251 sessions, datacenter-safe)
    // and MyStocks ChartDirector (multi-year closes) + AFX fallback, merging seamlessly.
    async fetchCandles(symbol, interval, from, to) {
        if (interval !== "1D")
            return [];
        const byDate = new Map();
        // When MyStocks circuit is closed, try MyStocks ChartDirector (multi-year coverage).
        if (Date.now() >= mystocksCircuitOpenUntil) {
            const msBars = await fetchDailyHistory(symbol, from, to);
            for (const bar of msBars) {
                if (bar?.BarTime) byDate.set(bar.BarTime.slice(0, 10), bar);
            }
        }
        // Always enrich/fallback with KenyanStocks real OHLCV (gives up to 251 latest bars
        // including real open/high/low/volume, and works cleanly on Render!).
        try {
            const ksBars = await kenyanstocksFallback.fetchCandles(symbol, interval, from, to);
            for (const bar of ksBars) {
                if (bar?.BarTime) byDate.set(bar.BarTime.slice(0, 10), bar);
            }
        }
        catch (err) {
            logger.warn({ symbol, err: err instanceof Error ? err.message : err }, "MyStocksClient: KenyanStocks candles fallback failed");
        }
        if (byDate.size > 0) {
            return [...byDate.values()].sort((a, b) => a.BarTime.localeCompare(b.BarTime));
        }
        try {
            return await afxFallback.fetchCandles(symbol, interval, from, to);
        }
        catch {
            return [];
        }
    }
    async fetchCompanyProfile(symbol) {
        return kenyanstocksFallback.fetchCompanyProfile(symbol);
    }
    async fetchFinancials(_symbol) {
        return [];
    }
    async fetchCorporateActions(_symbol, _since) {
        return [];
    }
    async fetchEarningsEvents(_symbol, _since) {
        return [];
    }
    async fetchOwnership(_symbol) {
        return [];
    }
    streamQuotes(symbols, onTick) {
        const targets = symbols.length ? symbols : KNOWN_NSE_SYMBOLS;
        let stopped = false;
        const poll = async () => {
            if (stopped)
                return;
            const quotes = await this.fetchQuotes(targets);
            for (const q of quotes)
                onTick(q);
        };
        poll();
        // Polling at the cache TTL rather than PRICE_POLL_INTERVAL_MS (which
        // defaults to 5s, sized for a real push feed) — no point polling
        // faster than this source's own ~30s update cadence, and it avoids
        // hammering a free third-party endpoint for nothing.
        const interval = setInterval(poll, CACHE_TTL_MS);
        return () => {
            stopped = true;
            clearInterval(interval);
        };
    }
}
