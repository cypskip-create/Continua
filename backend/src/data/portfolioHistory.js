import {marketDate,validDateOnly} from '../domain/marketDate.js';
import {DataRequestError,executeDataRequest} from './browserData.js';

const snapshotSyncCooldown = new Map();
const SNAPSHOT_SYNC_TTL_MS = 2 * 60_000;

export function clearSnapshotSyncCooldown(owner) {
 if (owner) snapshotSyncCooldown.delete(owner);
}

/** Records real daily portfolio valuations into public.portfolio_snapshots for dates
 *  from each holding's actual recorded creation date forward using recorded daily closes
 *  and live quotes. Never backcasts before a holding existed and never invents prices. */
export async function syncRecordedPortfolioSnapshots(database, claims, now = new Date()) {
 const owner = claims?.sub;
 if (!owner || typeof database?.connect !== 'function') return;
 const lastSync = snapshotSyncCooldown.get(owner) ?? 0;
 if (Date.now() - lastSync < SNAPSHOT_SYNC_TTL_MS) return;
 let client;
 try {
  client = await database.connect();
  await client.query('BEGIN');
  await client.query("SET LOCAL statement_timeout='6000ms'");
  await client.query('SET LOCAL ROLE authenticated');
  await client.query("SELECT set_config('request.jwt.claims',$1,true)", [JSON.stringify(claims ?? {})]);
  await client.query('SELECT public.continua_session_guard()');
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('portfolio_snapshots:' || $1, 0))", [owner]);

  const holdingsRes = await client.query(
   `SELECT upper(symbol) AS symbol, shares::double precision AS shares,
           avg_cost::double precision AS avg_cost,
           to_char((created_at AT TIME ZONE 'Africa/Nairobi')::date, 'YYYY-MM-DD') AS created_date
    FROM public.portfolios WHERE user_id = $1 AND shares > 0`,
   [owner],
  );
  const holdings = holdingsRes.rows;
  if (!holdings.length) {
   await client.query('COMMIT');
   return;
  }

  const today = marketDate(now);
  const existingRes = await client.query(
   `SELECT DISTINCT ON (snapshot_date)
           to_char(snapshot_date, 'YYYY-MM-DD') AS d,
           total_value::double precision AS total_value,
           total_cost::double precision AS total_cost
    FROM public.portfolio_snapshots
    WHERE user_id = $1
    ORDER BY snapshot_date, created_at DESC, id DESC`,
   [owner],
  );
  const existingByDate = new Map(existingRes.rows.map((r) => [r.d, r]));
  const symbols = [...new Set(holdings.map((h) => h.symbol))];
  const earliest = holdings.map((h) => h.created_date).filter(Boolean).sort()[0] ?? today;

  // Fetch recorded daily closes starting 30 days prior to seed lastSeenPrice across weekends/holidays/illiquid days,
  // pulling from both market.candles and market.observed_daily_closes (when present), plus live quotes.
  const [candlesRes, observedRes, quotesRes] = await Promise.all([
   database.query(
    `SELECT upper(s.symbol) AS symbol,
            to_char((c.bar_time AT TIME ZONE 'Africa/Nairobi')::date, 'YYYY-MM-DD') AS d,
            c.close::double precision AS close
     FROM market.candles c
     JOIN market.securities s ON s.id = c.security_id
     WHERE s.exchange = 'NSE' AND upper(s.symbol) = ANY($1::text[])
       AND c.interval = '1d' AND c.close > 0
       AND (c.bar_time AT TIME ZONE 'Africa/Nairobi')::date >= ($2::date - interval '90 days')::date
       AND (c.bar_time AT TIME ZONE 'Africa/Nairobi')::date <= $3::date
     ORDER BY d ASC`,
    [symbols, earliest, today],
   ).catch(() => ({ rows: [] })),
   database.query(
    `SELECT upper(s.symbol) AS symbol,
            to_char(o.observed_date, 'YYYY-MM-DD') AS d,
            o.close::double precision AS close
     FROM market.observed_daily_closes o
     JOIN market.securities s ON s.id = o.security_id
     WHERE s.exchange = 'NSE' AND upper(s.symbol) = ANY($1::text[])
       AND o.close > 0
       AND o.observed_date >= ($2::date - interval '90 days')::date
       AND o.observed_date <= $3::date
     ORDER BY d ASC`,
    [symbols, earliest, today],
   ).catch(() => ({ rows: [] })),
   database.query(
    `SELECT upper(s.symbol) AS symbol, q.last_price::double precision AS price
     FROM market.live_quotes q
     JOIN market.securities s ON s.id = q.security_id
     WHERE s.exchange = 'NSE' AND upper(s.symbol) = ANY($1::text[])
       AND q.last_price > 0 AND q.source <> 'mock'`,
    [symbols],
   ).catch(() => ({ rows: [] })),
  ]);

  // Build recorded daily close lookup per symbol (forward-fill across already-recorded closes)
  const closesByDate = new Map();
  const earliestCloseBySymbol = new Map();
  for (const row of [...candlesRes.rows, ...observedRes.rows]) {
   if (!row?.d || !row?.symbol || !Number.isFinite(row.close) || row.close <= 0) continue;
   if (!closesByDate.has(row.d)) closesByDate.set(row.d, new Map());
   closesByDate.get(row.d).set(row.symbol, row.close);
   if (!earliestCloseBySymbol.has(row.symbol)) earliestCloseBySymbol.set(row.symbol, row.close);
  }
  const livePrices = new Map(quotesRes.rows.map((r) => [r.symbol, r.price]));
  const candidateDates = [...new Set([...closesByDate.keys(), today])].sort();
  const lastSeenPrice = new Map();
  const inserts = [];
  let todayUpdate = null;

  for (const d of candidateDates) {
   const dayMap = closesByDate.get(d);
   if (dayMap) {
    for (const [sym, px] of dayMap.entries()) lastSeenPrice.set(sym, px);
   }
   if (d === today) {
    for (const [sym, px] of livePrices.entries()) lastSeenPrice.set(sym, px);
   }
   if (d < earliest) continue;
   const existing = existingByDate.get(d);
   if (existing && d !== today) continue;
   const activeHoldings = holdings.filter((h) => !h.created_date || h.created_date <= d);
   if (!activeHoldings.length) continue;
   let totalValue = 0;
   let totalCost = 0;
   let allPriced = true;
   for (const h of activeHoldings) {
    const px = lastSeenPrice.get(h.symbol) ?? earliestCloseBySymbol.get(h.symbol) ?? livePrices.get(h.symbol);
    if (!Number.isFinite(px) || px <= 0) {
     allPriced = false;
     break;
    }
    totalValue += h.shares * px;
    totalCost += h.shares * (Number.isFinite(h.avg_cost) && h.avg_cost >= 0 ? h.avg_cost : 0);
   }
   if (!allPriced || totalValue < 0 || totalCost < 0) continue;
   const roundedVal = Math.round(totalValue * 100) / 100;
   const roundedCost = Math.round(totalCost * 100) / 100;
   const roundedGain = Math.round((totalValue - totalCost) * 100) / 100;
   const roundedPct = totalCost > 0 ? Math.round(((totalValue - totalCost) / totalCost) * 10000) / 100 : 0;
   if (existing && d === today) {
    if (Math.abs(existing.total_value - roundedVal) >= 0.01 || Math.abs(existing.total_cost - roundedCost) >= 0.01) {
     todayUpdate = [owner, roundedVal, roundedCost, roundedGain, roundedPct, d];
    }
   } else {
    inserts.push([owner, roundedVal, roundedCost, roundedGain, roundedPct, d]);
   }
  }

  const batchInserts = inserts.slice(-90);
  if (batchInserts.length > 0) {
   await client.query(
    `INSERT INTO public.portfolio_snapshots (user_id, total_value, total_cost, total_gain, gain_percentage, snapshot_date)
     SELECT * FROM unnest($1::uuid[], $2::double precision[], $3::double precision[], $4::double precision[], $5::double precision[], $6::date[])`,
    [
     batchInserts.map((r) => r[0]),
     batchInserts.map((r) => r[1]),
     batchInserts.map((r) => r[2]),
     batchInserts.map((r) => r[3]),
     batchInserts.map((r) => r[4]),
     batchInserts.map((r) => r[5]),
    ],
   );
  }
  if (todayUpdate) {
   await client.query(
    `UPDATE public.portfolio_snapshots
     SET total_value = $2, total_cost = $3, total_gain = $4, gain_percentage = $5
     WHERE user_id = $1 AND snapshot_date = $6::date`,
    todayUpdate,
   );
  }
  await client.query('COMMIT');
  snapshotSyncCooldown.set(owner, Date.now());
 } catch {
  if (client) await client.query('ROLLBACK').catch(() => {});
 } finally {
  client?.release();
 }
}

/** Batch sync for scheduled hourly/post-close maintenance (ownedApplicationWorker).
 *  Records today's and any missing recent daily valuations for active portfolio owners. */
export async function syncAllRecordedPortfolioSnapshots(database, now = new Date()) {
 if (!database || typeof database.query !== 'function' || typeof database.connect !== 'function') {
  return { owners: 0, synced: 0 };
 }
 let owners = [];
 try {
  const res = await database.query(
   `SELECT DISTINCT user_id::text AS user_id FROM public.portfolios WHERE shares > 0 LIMIT 200`,
  );
  owners = res.rows.map((r) => r.user_id).filter(Boolean);
 } catch {
  return { owners: 0, synced: 0 };
 }
 let synced = 0;
 for (const owner of owners) {
  await syncRecordedPortfolioSnapshots(database, { sub: owner, role: 'authenticated' }, now);
  synced += 1;
 }
 return { owners: owners.length, synced };
}

// Recorded values only. Current holdings cannot establish historic ownership.
export function portfolioHistoryQuery(owner,search,now=new Date()){
 if(!owner)throw new DataRequestError('Sign in to continue',401);
 if([...search.keys()].some(key=>!['from','to'].includes(key))||[...search.keys()].some(key=>search.getAll(key).length!==1))throw new DataRequestError('Invalid history filters');
 const today=marketDate(now),from=search.get('from')??'2015-01-01',to=search.get('to')??today;
 const valid=validDateOnly;
 if(!valid(from)||!valid(to)||from>to||to>today||Date.parse(to)-Date.parse(from)>36525*86400000)throw new DataRequestError('Invalid history range');
 return {head:false,mutation:false,params:[owner,from,to],sql:`SELECT row_to_json(observation)::text payload FROM (
  SELECT DISTINCT ON(snapshot_date) to_char(snapshot_date,'YYYY-MM-DD') AS date,
   total_value AS value,total_cost AS cost,'recorded_portfolio_snapshot'::text AS basis
  FROM public.portfolio_snapshots WHERE user_id=$1 AND snapshot_date BETWEEN $2::date AND $3::date
   AND snapshot_date<=(CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Nairobi')::date AND total_value>=0 AND total_cost>=0
  ORDER BY snapshot_date,created_at DESC,id DESC LIMIT 1001
 ) observation ORDER BY date`};
}
export async function readPortfolioHistory(database,claims,search){
 return executeDataRequest(database,portfolioHistoryQuery(claims.sub,search),claims);
}
