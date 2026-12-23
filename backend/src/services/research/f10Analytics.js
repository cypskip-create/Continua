/** Clean-room Moomoo F10 Deep Fundamentals Service
 *  Combines canonical annual filing history + historical PE/PB/PS valuation bands
 *  through the bounded Python financial-engine worker. */
import { financialsRepository } from "../../storage/repositories/financialsRepository.js";
import { securitiesRepository } from "../../storage/repositories/securitiesRepository.js";
import { valuationHistory } from "../technical/valuationHistoryService.js";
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
    const [periods, peHist, pbHist, psHist] = await Promise.all([
        financialsRepository.getHistoricalPeriods(securityId, "annual", 15),
        valuationHistory(exchange, symbol, "pe", 5).catch(() => null),
        valuationHistory(exchange, symbol, "pb", 5).catch(() => null),
        valuationHistory(exchange, symbol, "ps", 5).catch(() => null),
    ]);
    const [bundle, pbBands, psBands] = await Promise.all([
        moomooEngineService.f10Bundle(periods, peHist?.points ?? [], sectorKind),
        pbHist?.points?.length ? moomooEngineService.valuationBands(pbHist.points) : null,
        psHist?.points?.length ? moomooEngineService.valuationBands(psHist.points) : null,
    ]);
    return {
        symbol,
        exchange,
        generatedAt: new Date().toISOString(),
        ...bundle.moatHealth,
        valuationBands: {
            pe: peHist?.points?.length ? bundle.valuationBands : null,
            pb: pbBands,
            ps: psBands,
        },
    };
}
