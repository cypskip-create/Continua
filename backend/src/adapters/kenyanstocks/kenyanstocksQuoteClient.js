/**
 * KenyanStocks SSR Nuxt-data client for live NSE quotes, security directory,
 * daily OHLCV history, and company profiles/financial summaries.
 *
 * KenyanStocks (https://kenyanstocks.com) is an already-registered NSE publisher
 * source used across Continua. Its SSR pages embed structured Nuxt 3 devalue
 * payloads inside `<script id="__NUXT_DATA__">`:
 *  - GET /stocks -> key "/data/stocks/v1/all" contains all ~56 active NSE stocks
 *    (live close, previous_price, high, low, volume, shares_issued, 52W range,
 *    ISIN, sector, company_name, close_date) in ONE HTTP request.
 *  - GET /stock/nse/{SLUG} -> key "/data/web/v1/symbols/{SLUG}/nse" contains
 *    company_details, ~250 real daily OHLCV bars, and multi-year financial_analysis.
 *
 * Unlike live.mystocks.co.ke and afx.kwayisi.org, KenyanStocks serves datacenter
 * egress (Render) reliably without IP blocking.
 */
import { loadHtml } from "../../utils/htmlDom.js";
import { logger } from "../../monitoring/logger.js";
import { isMarketOpen } from "../../config/tradingCalendar.js";

const BASE_URL = "https://kenyanstocks.com";
const USER_AGENT = "ContinuaBot/1.0 (+https://github.com/cypskip-create/Continua)";

const ALL_STOCKS_CACHE_TTL_MS = 30_000;
const ALL_STOCKS_STALE_TTL_MS = 10 * 60_000;
const DETAIL_CACHE_TTL_MS = 5 * 60_000;

/** Canonical Continua ticker -> KenyanStocks slug */
const CANONICAL_TO_KS = {
    DTB: "DTK",
    STANBIC: "SBIC",
    HFCB: "HFCK",
    WTK: "WTKL",
    XPRS: "XPLC",
};

/** KenyanStocks symbol -> canonical Continua ticker */
const KS_TO_CANONICAL = {
    DTK: "DTB",
    SBIC: "STANBIC",
    HFCK: "HFCB",
    WTKL: "WTK",
    XPLC: "XPRS",
};

export function toKenyanStocksSlug(symbol) {
    const upper = String(symbol ?? "").trim().toUpperCase();
    return CANONICAL_TO_KS[upper] ?? upper;
}

export function fromKenyanStocksSymbol(symbol) {
    const upper = String(symbol ?? "").trim().toUpperCase();
    return KS_TO_CANONICAL[upper] ?? upper;
}

/**
 * Decodes Nuxt 3's flat-index `devalue` array format (`<script id="__NUXT_DATA__">`).
 * Pure function with cycle protection and zero external dependencies.
 */
export function decodeNuxtData(rawJson) {
    if (typeof rawJson !== "string" || !rawJson.trim()) return null;
    let arr;
    try {
        arr = JSON.parse(rawJson);
    } catch {
        return null;
    }
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const memo = new Map();
    const visiting = new Set();

    function resolve(idx, depth = 0) {
        if (typeof idx !== "number" || !Number.isInteger(idx) || idx < 0 || idx >= arr.length) {
            return idx;
        }
        if (memo.has(idx)) return memo.get(idx);
        if (visiting.has(idx) || depth > 40) return null;
        const val = arr[idx];
        if (val === null || typeof val !== "object") return val;

        visiting.add(idx);
        try {
            if (Array.isArray(val)) {
                if (val.length === 2 && typeof val[0] === "string") {
                    if (val[0] === "ShallowReactive" || val[0] === "Reactive" || val[0] === "Ref" || val[0] === "ShallowRef") {
                        const unwrapped = resolve(val[1], depth + 1);
                        memo.set(idx, unwrapped);
                        return unwrapped;
                    }
                    if (val[0] === "Date") {
                        memo.set(idx, val[1]);
                        return val[1];
                    }
                    if (val[0] === "EmptyShallowRef" || val[0] === "EmptyRef") {
                        memo.set(idx, null);
                        return null;
                    }
                }
                const out = [];
                memo.set(idx, out);
                for (const item of val) out.push(resolve(item, depth + 1));
                return out;
            }
            const obj = {};
            memo.set(idx, obj);
            for (const [k, v] of Object.entries(val)) {
                obj[k] = resolve(v, depth + 1);
            }
            return obj;
        } finally {
            visiting.delete(idx);
        }
    }

    return resolve(0, 0);
}

export function extractNuxtPayload(html) {
    if (typeof html !== "string" || !html) return null;
    const $ = loadHtml(html);
    const scriptText = $("script#__NUXT_DATA__").first().text();
    if (!scriptText) return null;
    return decodeNuxtData(scriptText);
}

function round2(n) {
    return Math.round(n * 100) / 100;
}

function finitePositive(v) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
}

function nairobiDateString(now = new Date()) {
    try {
        const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Africa/Nairobi",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).formatToParts(now);
        const y = parts.find((p) => p.type === "year")?.value;
        const m = parts.find((p) => p.type === "month")?.value;
        const d = parts.find((p) => p.type === "day")?.value;
        if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
        // Fallback to UTC+3 arithmetic
    }
    return new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
}

function resolveEventTimestamp(closeDate, now = new Date()) {
    const clean = typeof closeDate === "string" ? closeDate.trim().slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return now.toISOString();
    const todayEat = nairobiDateString(now);
    if (clean === todayEat) {
        // While NSE is actively trading today, stamp with current UTC observation time
        // so quote freshness checks accurately reflect live polling; after 15:00 EAT close
        // stamp at 15:00 EAT (12:00 UTC) unless we are still before 12:00 UTC.
        const closeUtcMs = Date.parse(`${clean}T12:00:00.000Z`);
        if (isMarketOpen("NSE", now) || now.getTime() < closeUtcMs) {
            return now.toISOString();
        }
        return `${clean}T12:00:00.000Z`;
    }
    return `${clean}T12:00:00.000Z`;
}

/** Maps one KenyanStocks `/data/stocks/v1/all` row to Continua's canonical raw quote contract. */
export function mapKenyanStocksQuote(item, canonicalSymbolOverride, now = new Date()) {
    if (!item || typeof item !== "object") return null;
    const close = finitePositive(item.close);
    if (close === null) return null;
    const rawSym = String(item.symbol ?? "").trim().toUpperCase();
    if (!rawSym) return null;
    const symbol = canonicalSymbolOverride ?? fromKenyanStocksSymbol(rawSym);
    const prevClose = finitePositive(item.previous_price) ?? close;
    const rawHigh = finitePositive(item.high) ?? close;
    const rawLow = finitePositive(item.low) ?? close;
    const high = Math.max(rawHigh, close);
    const low = Math.min(rawLow, close);
    // Keep Open consistent with [low, high] bounds required by QuoteSchema.
    const open = Math.min(high, Math.max(low, prevClose));
    const change = round2(close - prevClose);
    const changePct = prevClose > 0 ? round2(((close - prevClose) / prevClose) * 100) : 0;
    const rawVol = Number(item.volume);
    const volume = Number.isFinite(rawVol) && rawVol >= 0 ? Math.round(rawVol) : 0;
    const sharesIssued = finitePositive(item.shares_issued);
    const marketCapMn = sharesIssued !== null ? round2((close * sharesIssued) / 1_000_000) : undefined;
    const statusRaw = String(item.trading_status ?? "").trim().toLowerCase();
    const tradingStatus = statusRaw === "suspended" ? "SUSPENDED" : statusRaw === "halted" ? "HALTED" : "ACTIVE";
    return {
        Symbol: symbol,
        LastTradedPrice: round2(close),
        Open: round2(open),
        High: round2(high),
        Low: round2(low),
        PrevClose: round2(prevClose),
        Change: change,
        ChangePct: changePct,
        Volume: volume,
        ...(marketCapMn !== undefined ? { MarketCapMn: marketCapMn } : {}),
        Currency: "KES",
        TradingStatus: tradingStatus,
        EventTimestamp: resolveEventTimestamp(item.close_date, now),
    };
}

let allStocksCache = null; // { rows: Array, fetchedAt: number }
let inFlightAllStocks = null;
const detailCache = new Map(); // slug -> { data, fetchedAt }
const inFlightDetail = new Map();

export function clearKenyanStocksCache() {
    allStocksCache = null;
    inFlightAllStocks = null;
    detailCache.clear();
    inFlightDetail.clear();
}

async function fetchAllStocksRaw() {
    if (allStocksCache && Date.now() - allStocksCache.fetchedAt < ALL_STOCKS_CACHE_TTL_MS) {
        return allStocksCache.rows;
    }
    if (inFlightAllStocks) return inFlightAllStocks;
    inFlightAllStocks = (async () => {
        try {
            const res = await fetch(`${BASE_URL}/stocks`, {
                headers: {
                    Accept: "text/html,application/xhtml+xml",
                    "User-Agent": USER_AGENT,
                },
                signal: AbortSignal.timeout(12_000),
            });
            if (!res.ok) {
                logger.warn({ status: res.status }, "KenyanStocksClient: /stocks non-OK response");
                return allStocksCache && Date.now() - allStocksCache.fetchedAt < ALL_STOCKS_STALE_TTL_MS
                    ? allStocksCache.rows
                    : [];
            }
            const html = await res.text();
            const root = extractNuxtPayload(html);
            const dataObj = root?.data ?? {};
            const allEntry = dataObj["/data/stocks/v1/all"]
                ?? Object.entries(dataObj).find(([k]) => k.includes("/stocks/v1/all"))?.[1];
            const rows = Array.isArray(allEntry?.data) ? allEntry.data : Array.isArray(allEntry) ? allEntry : [];
            if (rows.length > 0) {
                allStocksCache = { rows, fetchedAt: Date.now() };
                return rows;
            }
            return allStocksCache && Date.now() - allStocksCache.fetchedAt < ALL_STOCKS_STALE_TTL_MS
                ? allStocksCache.rows
                : [];
        } catch (err) {
            logger.warn({ err: err instanceof Error ? err.message : err }, "KenyanStocksClient: /stocks fetch failed");
            return allStocksCache && Date.now() - allStocksCache.fetchedAt < ALL_STOCKS_STALE_TTL_MS
                ? allStocksCache.rows
                : [];
        } finally {
            inFlightAllStocks = null;
        }
    })();
    return inFlightAllStocks;
}

async function fetchStockDetailRaw(symbol) {
    const slug = toKenyanStocksSlug(symbol);
    const cached = detailCache.get(slug);
    if (cached && Date.now() - cached.fetchedAt < DETAIL_CACHE_TTL_MS) {
        return cached.data;
    }
    if (inFlightDetail.has(slug)) return inFlightDetail.get(slug);
    const job = (async () => {
        try {
            const res = await fetch(`${BASE_URL}/stock/nse/${encodeURIComponent(slug)}`, {
                headers: {
                    Accept: "text/html,application/xhtml+xml",
                    "User-Agent": USER_AGENT,
                },
                signal: AbortSignal.timeout(12_000),
            });
            if (!res.ok) return null;
            const html = await res.text();
            const root = extractNuxtPayload(html);
            const dataObj = root?.data ?? {};
            const entry = dataObj[`/data/web/v1/symbols/${slug}/nse`]
                ?? Object.entries(dataObj).find(([k]) => k.includes(`/symbols/${slug}/`))?.[1];
            const detail = entry?.data ?? null;
            if (detail && typeof detail === "object") {
                detailCache.set(slug, { data: detail, fetchedAt: Date.now() });
                return detail;
            }
            return null;
        } catch (err) {
            logger.warn({ symbol, slug, err: err instanceof Error ? err.message : err }, "KenyanStocksClient: detail fetch failed");
            return null;
        } finally {
            inFlightDetail.delete(slug);
        }
    })();
    inFlightDetail.set(slug, job);
    return job;
}

export class KenyanStocksClient {
    async fetchSecurities() {
        const rows = await fetchAllStocksRaw();
        return rows
            .filter((r) => r && typeof r.symbol === "string" && r.symbol.trim())
            .map((r) => {
                const symbol = fromKenyanStocksSymbol(r.symbol);
                const sectorName = typeof r.sector?.name === "string" && r.sector.name.trim()
                    ? r.sector.name.trim()
                    : "Unknown";
                const companyName = typeof r.company_name === "string" && r.company_name.trim()
                    ? r.company_name.trim()
                    : symbol;
                const statusRaw = String(r.trading_status ?? "").trim().toLowerCase();
                return {
                    Symbol: symbol,
                    ISIN: typeof r.isin_code === "string" ? r.isin_code.trim() : "",
                    CompanyName: companyName,
                    Sector: sectorName,
                    Industry: sectorName,
                    ListingDate: "1990-01-01",
                    TradingStatus: statusRaw === "suspended" ? "SUSPENDED" : statusRaw === "halted" ? "HALTED" : "ACTIVE",
                };
            });
    }

    async fetchQuotes(symbols = []) {
        const rows = await fetchAllStocksRaw();
        if (!rows.length) return [];
        const bySlug = new Map();
        const byCanonical = new Map();
        for (const row of rows) {
            if (!row?.symbol) continue;
            const slug = String(row.symbol).trim().toUpperCase();
            const canonical = fromKenyanStocksSymbol(slug);
            bySlug.set(slug, row);
            byCanonical.set(canonical, row);
        }
        const now = new Date();
        if (!symbols.length) {
            return rows.map((r) => mapKenyanStocksQuote(r, undefined, now)).filter(Boolean);
        }
        const results = [];
        for (const sym of symbols) {
            const upper = String(sym).trim().toUpperCase();
            const row = byCanonical.get(upper) ?? bySlug.get(toKenyanStocksSlug(upper));
            if (!row) continue;
            const mapped = mapKenyanStocksQuote(row, upper, now);
            if (mapped) results.push(mapped);
        }
        return results;
    }

    async fetchCandles(symbol, interval, from, to) {
        if (interval !== "1D") return [];
        const detail = await fetchStockDetailRaw(symbol);
        const history = Array.isArray(detail?.historical_data) ? detail.historical_data : [];
        if (!history.length) return [];
        const fromDate = typeof from === "string" ? from.slice(0, 10) : "1990-01-01";
        const toDate = typeof to === "string" ? to.slice(0, 10) : new Date().toISOString().slice(0, 10);
        const canonical = String(symbol).trim().toUpperCase();
        const bars = [];
        for (const item of history) {
            const date = typeof item?.date === "string" ? item.date.trim().slice(0, 10) : "";
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < fromDate || date > toDate) continue;
            const close = finitePositive(item.close);
            if (close === null) continue;
            const open = finitePositive(item.open) ?? close;
            const rawHigh = finitePositive(item.high) ?? close;
            const rawLow = finitePositive(item.low) ?? close;
            const high = Math.max(rawHigh, open, close);
            const low = Math.min(rawLow, open, close);
            const rawVol = Number(item.volume);
            const volume = Number.isFinite(rawVol) && rawVol >= 0 ? Math.round(rawVol) : 0;
            bars.push({
                Symbol: canonical,
                Interval: "1D",
                BarTime: `${date}T12:00:00.000Z`,
                O: round2(open),
                H: round2(high),
                L: round2(low),
                C: round2(close),
                V: volume,
            });
        }
        return bars.sort((a, b) => a.BarTime.localeCompare(b.BarTime));
    }

    async fetchCompanyProfile(symbol) {
        const detail = await fetchStockDetailRaw(symbol);
        const desc = typeof detail?.company_details?.description === "string"
            ? detail.company_details.description.trim()
            : "";
        if (!desc) return null;
        return {
            Symbol: String(symbol).trim().toUpperCase(),
            Description: desc,
            Headquarters: "Nairobi, Kenya",
            ChiefExecutive: undefined,
            EmployeeCount: undefined,
            FoundedYear: undefined,
            Website: undefined,
        };
    }

    async fetchFinancialAnalysis(symbol) {
        const detail = await fetchStockDetailRaw(symbol);
        return Array.isArray(detail?.financial_analysis) ? detail.financial_analysis : [];
    }
}
