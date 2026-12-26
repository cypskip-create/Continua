import {createHash} from 'node:crypto';
import {getEngineBundle} from './engineBundle.js';
import {candlesRepository} from '../../storage/repositories/candlesRepository.js';
import {corporateActionsRepository} from '../../storage/repositories/corporateActionsRepository.js';
import {securitiesRepository} from '../../storage/repositories/securitiesRepository.js';
import {cache} from '../../storage/cache.js';
import {pythonCalculation} from './pythonCalculations.js';
import {ApiError} from '../../api/middleware/errorHandler.js';

import {loadTechnicalBars} from '../technical/technicalBars.js';

/** Quote revisions invalidate this public issuer-history cache. Corrections
 * without a new quote expire within 30 seconds. No owned portfolio is cached.
 */
export async function riskHistory(securityId, quoteAsOf, lookbackDays=365) {
    const revision=createHash('sha256').update(String(quoteAsOf)).digest('hex');
    return cache.getOrSet(`risk-history:v3:${securityId}:${revision}:${lookbackDays}`,30_000,async()=>{
        const now=new Date(),from=new Date(now.getTime()-lookbackDays*86400000).toISOString();
        const [rawCandles,actions]=await Promise.all([candlesRepository.getCandles(securityId,'1d',from,now.toISOString()),corporateActionsRepository.getBySecurity(securityId)]);
        const quoteDay = typeof quoteAsOf === 'string' ? quoteAsOf.slice(0, 10) : null;
        const latestCandleDay = rawCandles.length ? String(rawCandles[rawCandles.length - 1]?.timestamp ?? '').slice(0, 10) : null;
        const candlesStale = rawCandles.length < 25 || (quoteDay && (!latestCandleDay || (Date.parse(quoteDay) - Date.parse(latestCandleDay)) > 5 * 86_400_000));
        let bars = rawCandles;
        if (candlesStale && securityId.includes(':')) {
            const [exchange, symbol] = securityId.split(':');
            const loaded = await loadTechnicalBars(exchange, symbol, from, now.toISOString()).catch(() => null);
            if (loaded?.bars?.length > rawCandles.length) {
                bars = loaded.bars;
            }
        }
        return {bars:bars.map(b=>({timestamp:b.timestamp,close:b.close,volume:b.volume,sourceUrl:b.sourceUrl})),actions};
    });
}
export async function getStockRisk(symbol) {
    const instruments=await securitiesRepository.listInstruments('NSE');
    const instrument=instruments.find(i=>i.symbol===symbol);
    if(!instrument)throw new ApiError(404,'Unknown stock');
    const bundle=await getEngineBundle(symbol,'NSE');
    const {bars,actions}=await riskHistory(instrument.securityId,bundle.quote?.timestamp,400);
    return pythonCalculation('stock_risk',[{symbol:bundle.symbol,currency:bundle.currency,sector:instrument.sector,quote:bundle.quote},bars,actions,new Date().toISOString()]);
}
