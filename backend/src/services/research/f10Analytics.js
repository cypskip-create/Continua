/** Clean-room Moomoo F10 Deep Fundamentals Service
 *  Combines canonical annual filing history + historical PE/PB/PS valuation bands
 *  through the bounded Python financial-engine worker. */
import { financialsRepository } from "../../storage/repositories/financialsRepository.js";
import { securitiesRepository } from "../../storage/repositories/securitiesRepository.js";
import { valuationHistoryMulti } from "../technical/valuationHistoryService.js";
import { moomooEngineService } from "../technical/moomooEngineService.js";
import { ApiError } from "../../api/middleware/errorHandler.js";

export async function getF10Analytics(symbol, exchange = "NSE") {
    const profile = await securitiesRepository.getCompanyProfile(exchange, symbol);
    const security = profile?.security ?? (await securitiesRepository.getBySymbol(exchange, symbol));
    if (!security)
        throw new ApiError(404, `Security ${symbol} not found on ${exchange}`);
    const securityId = security.id;
    const rawSector = String(profile?.sector?.name ?? profile?.company?.sectorName ?? "").toLowerCase();
    const sectorKind = /bank|insur|financ/.test(rawSector) ? "financial" : "general";
    // Single DB pass for annual periods + 5Y candles across all three valuation ratios
    // (cuts 10 Postgres queries down to 2, and 3 Python RPCs down to 1).
    let periods;
    let ratioSeries = { pe: [], pb: [], ps: [] };
    try {
        const multi = await valuationHistoryMulti(exchange, symbol, ["pe", "pb", "ps"], 5, {
            ratiosOnly: true,
            skipQuote: true,
        });
        periods = Array.isArray(multi.periods) ? multi.periods.slice(-15) : [];
        ratioSeries = multi.ratioSeries;
    } catch {
        periods = await financialsRepository.getHistoricalPeriods(securityId, "annual", 15);
    }
    const bundle = await moomooEngineService.f10Bundle(periods, ratioSeries, sectorKind);
    const bandsByRatio = bundle.valuationBandsByRatio ?? { pe: bundle.valuationBands ?? null, pb: null, ps: null };
    return {
        symbol,
        exchange,
        generatedAt: new Date().toISOString(),
        ...bundle.moatHealth,
        valuationBands: {
            pe: ratioSeries.pe.length ? (bandsByRatio.pe ?? null) : null,
            pb: ratioSeries.pb.length ? (bandsByRatio.pb ?? null) : null,
            ps: ratioSeries.ps.length ? (bandsByRatio.ps ?? null) : null,
        },
    };
}

