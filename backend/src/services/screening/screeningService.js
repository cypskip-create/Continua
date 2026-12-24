/**
 * Powers the Moomoo-inspired stock screener V2: filter the whole exchange by any
 * combination of quote + ratio + momentum + score fields or preset strategies.
 * Kept as one parameterized SQL query rather than N+1 lookups.
 */
import { query } from "../../storage/db.js";

export const SCREENER_PRESETS = {
    value_gems: {
        id: "value_gems",
        name: "Value Gems",
        description: "Low valuation multiples (P/E <= 12, P/B <= 1.5) with positive profitability (ROE >= 8%).",
        filters: { maxPe: 12, maxPb: 1.5, minRoe: 0.08, sortBy: "pe", sortDirection: "asc" },
    },
    high_dividend: {
        id: "high_dividend",
        name: "High Dividend NSE",
        description: "Income-focused NSE stocks yielding >= 6% with sustainable margins (>= 5%).",
        filters: { minDividendYield: 0.06, minNetMargin: 0.05, sortBy: "dividendYield", sortDirection: "desc" },
    },
    quality_compounders: {
        id: "quality_compounders",
        name: "Quality Compounders",
        description: "High return on equity (ROE >= 15%) and strong net margins (>= 10%).",
        filters: { minRoe: 0.15, minNetMargin: 0.10, sortBy: "roe", sortDirection: "desc" },
    },
    momentum_leaders: {
        id: "momentum_leaders",
        name: "Momentum Leaders",
        description: "Stocks outperforming over the past 3 months (>= +5%) with active participation.",
        filters: { minMomentum3m: 0.05, sortBy: "priceMomentum3m", sortDirection: "desc" },
    },
    low_debt_defensive: {
        id: "low_debt_defensive",
        name: "Low-Debt Defensive",
        description: "Conservative balance sheets (D/E <= 0.8, Current Ratio >= 1.5) with >= 3% yield.",
        filters: { maxDebtToEquity: 0.8, minCurrentRatio: 1.5, minDividendYield: 0.03, sortBy: "afriScore", sortDirection: "desc" },
    },
    oversold_pullbacks: {
        id: "oversold_pullbacks",
        name: "Pullback Watch",
        description: "Quality companies (ROE >= 10%) experiencing a short-term session pullback.",
        filters: { maxChangePercent: -1, minRoe: 0.10, sortBy: "changePercent", sortDirection: "asc" },
    },
    blue_chip_banks: {
        id: "blue_chip_banks",
        name: "NSE Banking Leaders",
        description: "Profitable Kenyan banks trading at attractive P/B (<= 1.6) with >= 12% ROE.",
        filters: { sector: "banking", maxPb: 1.6, minRoe: 0.12, sortBy: "dividendYield", sortDirection: "desc" },
    },
    high_volume_movers: {
        id: "high_volume_movers",
        name: "Active Session Movers",
        description: "Most actively traded NSE equities advancing in the latest session.",
        filters: { minChangePercent: 1, minVolume: 50000, sortBy: "volume", sortDirection: "desc" },
    },
};

const SORT_COLUMNS = {
    afriScore: "sc.afri_score",
    changePercent: "q.change_percent",
    marketCap: "q.market_cap",
    dividendYield: "r.dividend_yield",
    pe: "r.pe",
    pb: "r.pb",
    roe: "r.roe",
    roa: "r.roa",
    netMargin: "r.net_margin",
    debtToEquity: "r.debt_to_equity",
    volume: "q.volume",
    lastPrice: "q.last_price",
    priceMomentum3m: "r.price_momentum_3m",
};

export const screeningService = {
    listPresets() {
        return Object.values(SCREENER_PRESETS);
    },
    async screen(rawFilters) {
        const presetDef = rawFilters.preset && Object.hasOwn(SCREENER_PRESETS, rawFilters.preset) ? SCREENER_PRESETS[rawFilters.preset] : null;
        const filters = presetDef ? { ...presetDef.filters, ...Object.fromEntries(Object.entries(rawFilters).filter(([, v]) => v !== undefined)) } : rawFilters;

        const conditions = ["s.exchange = $1", "s.status = 'active'"];
        const params = [filters.exchange];
        let p = 2;

        if (filters.sector) {
            conditions.push(`LOWER(c.id) = LOWER($${p++})`);
            params.push(filters.sector);
        }
        if (filters.search) {
            const term = `%${String(filters.search).trim().toLowerCase()}%`;
            conditions.push(`(LOWER(s.symbol) LIKE $${p} OR LOWER(co.name) LIKE $${p})`);
            params.push(term);
            p++;
        }
        if (filters.minPrice != null) { conditions.push(`q.last_price >= $${p++}`); params.push(filters.minPrice); }
        if (filters.maxPrice != null) { conditions.push(`q.last_price <= $${p++}`); params.push(filters.maxPrice); }
        if (filters.minMarketCap != null) { conditions.push(`q.market_cap >= $${p++}`); params.push(filters.minMarketCap); }
        if (filters.maxMarketCap != null) { conditions.push(`q.market_cap <= $${p++}`); params.push(filters.maxMarketCap); }
        if (filters.minPe != null) { conditions.push(`r.pe >= $${p++}`); params.push(filters.minPe); }
        if (filters.maxPe != null) { conditions.push(`r.pe > 0 AND r.pe <= $${p++}`); params.push(filters.maxPe); }
        if (filters.minPb != null) { conditions.push(`r.pb >= $${p++}`); params.push(filters.minPb); }
        if (filters.maxPb != null) { conditions.push(`r.pb > 0 AND r.pb <= $${p++}`); params.push(filters.maxPb); }
        if (filters.minRoe != null) { conditions.push(`r.roe >= $${p++}`); params.push(filters.minRoe); }
        if (filters.minRoa != null) { conditions.push(`r.roa >= $${p++}`); params.push(filters.minRoa); }
        if (filters.minNetMargin != null) { conditions.push(`r.net_margin >= $${p++}`); params.push(filters.minNetMargin); }
        if (filters.maxDebtToEquity != null) { conditions.push(`r.debt_to_equity <= $${p++}`); params.push(filters.maxDebtToEquity); }
        if (filters.minCurrentRatio != null) { conditions.push(`r.current_ratio >= $${p++}`); params.push(filters.minCurrentRatio); }
        if (filters.minDividendYield != null) { conditions.push(`r.dividend_yield >= $${p++}`); params.push(filters.minDividendYield); }
        if (filters.maxDividendYield != null) { conditions.push(`r.dividend_yield <= $${p++}`); params.push(filters.maxDividendYield); }
        if (filters.minChangePercent != null) { conditions.push(`q.change_percent >= $${p++}`); params.push(filters.minChangePercent); }
        if (filters.maxChangePercent != null) { conditions.push(`q.change_percent <= $${p++}`); params.push(filters.maxChangePercent); }
        if (filters.minVolume != null) { conditions.push(`q.volume >= $${p++}`); params.push(filters.minVolume); }
        if (filters.minMomentum3m != null) { conditions.push(`r.price_momentum_3m >= $${p++}`); params.push(filters.minMomentum3m); }
        if (filters.minAfriScore != null) { conditions.push(`sc.afri_score >= $${p++}`); params.push(filters.minAfriScore); }

        const sortColumn = typeof filters.sortBy === "string" && Object.hasOwn(SORT_COLUMNS, filters.sortBy) ? SORT_COLUMNS[filters.sortBy] : SORT_COLUMNS.afriScore;
        const direction = filters.sortDirection === "asc" ? "ASC" : "DESC";
        const limit = Math.min(filters.limit ?? 50, 200);
        const res = await query(`SELECT s.symbol, s.id as "securityId", co.name as "companyName", c.name as sector,
              q.last_price as "lastPrice", q.change_percent as "changePercent", q.market_cap as "marketCap",
              q.volume, q.open, q.high, q.low, q.previous_close as "previousClose",
              r.pe, r.pb, r.roe, r.roa, r.net_margin as "netMargin", r.debt_to_equity as "debtToEquity",
              r.payout_ratio as "payoutRatio", r.current_ratio as "currentRatio", r.as_of as "ratiosAsOf",
              r.price_momentum_3m as "priceMomentum3m",
              r.dividend_yield as "dividendYield", sc.afri_score as "afriScore"
       FROM market.securities s
       JOIN market.companies co ON co.id = s.company_id
       LEFT JOIN market.sectors c ON c.id = co.sector_id
       LEFT JOIN market.live_quotes q ON q.security_id = s.id
       LEFT JOIN market.computed_ratios r ON r.security_id = s.id
       LEFT JOIN market.afri_scores sc ON sc.security_id = s.id AND sc.inputs->>'methodologyVersion'='continua-c-score-v2'
         AND sc.as_of=q.event_timestamp AND q.event_timestamp<=now() AND q.event_timestamp>=now()-interval '7 days' AND q.source<>'mock'
       WHERE ${conditions.join(" AND ")}
       ORDER BY ${sortColumn} ${direction} NULLS LAST
       LIMIT $${p}`, [...params, limit]);
        return res.rows;
    },
};
