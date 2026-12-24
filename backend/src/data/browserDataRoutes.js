import {logger} from '../monitoring/logger.js';
import {ensureDefaultWatchlist} from './watchlistIntegrity.js';
import {authenticationFailure} from '../auth/authErrors.js';
import express from 'express';
import {rateLimit,ipKeyGenerator} from 'express-rate-limit';
import {BoundedMemoryRateStore} from '../api/middleware/sharedRateStore.js';
import {rateLimitClientIP} from '../api/middleware/edgeClientIdentity.js';
import {compileDataRequest,executeDataRequest,DataRequestError} from './browserData.js';
import {readCommunityFeed} from './communityFeed.js';
import {readPortfolioHistory,clearSnapshotSyncCooldown,syncRecordedPortfolioSnapshots} from './portfolioHistory.js';
const failureStatus=error=>error.status??(error.code==='42501'?403:['23503','23505'].includes(error.code)?409:error.code==='23514'?422:error.code?.startsWith('22')?400:503);
const rpcMap=new Map([
 ['continua_handle_available',{sqlName:'"continua_handle_available"',required:['p_handle'],optional:[]}],
 ['company_processing_status',{sqlName:'"company_processing_status"',required:['p_symbol'],optional:[],anonymous:true}],
 ['get_research_quota',{sqlName:'"get_research_quota"',required:['p_symbol'],optional:[]}],
 ['record_research_view',{sqlName:'"record_research_view"',required:['p_symbol'],optional:[]}],
 ['post_poll_result',{sqlName:'"post_poll_result"',required:['p_post_id'],optional:['p_choice']}],
 ['community_set_safety',{sqlName:'"community_set_safety"',required:['p_target','p_kind','p_enabled'],optional:[]}],
 ['community_submit_report',{sqlName:'"community_submit_report"',required:['p_kind','p_target','p_reason'],optional:['p_details']}],
]);
export function createBrowserDataRouter({database,verifyAccess}){
 const router=express.Router();
 router.use(rateLimit({windowMs:60000,limit:600,standardHeaders:false,legacyHeaders:false,store:new BoundedMemoryRateStore(),keyGenerator:(req,res)=>ipKeyGenerator(rateLimitClientIP(req,res))}));
 router.use((req,res,next)=>{res.set('Cache-Control','private, no-store');res.set('Pragma','no-cache');next();});
 const identity=async req=>{const token=req.header('x-user-token')??req.header('authorization')?.replace(/^Bearer /,'');if(!token)return null;try{return (await verifyAccess(token)).claims;}catch(error){throw authenticationFailure(error);}};
 router.get('/portfolio_history',async(req,res)=>{try{
  const claims=await identity(req);if(!claims)return res.status(401).json({message:'Sign in to continue',code:'AUTH_REQUIRED'});
  const result=await readPortfolioHistory(database,claims,new URL(req.originalUrl,'https://owned.invalid').searchParams);
  if(result.rows>1000)throw new DataRequestError('Choose a shorter portfolio history range',413);
  if(typeof database?.query==='function'){void syncRecordedPortfolioSnapshots(database,claims);}
  res.type('json').send(result.json);
 }catch(error){logger.warn({operation:'portfolio_history',category:typeof error.code==='string'&&/^(?:[A-Z0-9_]{3,40})$/.test(error.code)?error.code:'unclassified',status:failureStatus(error)},'Recorded history read rejected');if(error.code==='AUTH_UNAVAILABLE')res.set('Retry-After','5');res.status(failureStatus(error)).json({message:error instanceof DataRequestError?error.message:'Portfolio history could not complete',code:error.code??'HISTORY_UNAVAILABLE'});}});
 router.get('/community_feed',async(req,res)=>{try{const claims=await identity(req);if(!claims)return res.status(401).json({message:'Sign in to continue',code:'AUTH_REQUIRED'});const search=new URL(req.originalUrl,'https://owned.invalid').searchParams;if([...search].some(([key,value])=>key==='select'?value!=='*':key==='author'?!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value):true)||['select','author'].some(key=>search.getAll(key).length>1))throw new DataRequestError('Feed filters are unavailable');const result=await readCommunityFeed(database,claims,{author:search.get('author')??undefined});res.type('json').send(result.json);}catch(error){if(error.code==='AUTH_UNAVAILABLE')res.set('Retry-After','5');res.status(failureStatus(error)).json({message:'Community feed could not complete',code:error.code??'FEED_UNAVAILABLE'});}});
 router.post('/rpc/continua_ensure_default_watchlist',async(req,res)=>{try{const claims=await identity(req);if(!claims)return res.status(401).json({message:'Sign in to continue',code:'AUTH_REQUIRED'});if(!req.body||Array.isArray(req.body)||Object.keys(req.body).length)throw new DataRequestError('No owner parameter is accepted');res.json(await ensureDefaultWatchlist(database,claims));}catch(error){if(error.code==='AUTH_UNAVAILABLE')res.set('Retry-After','5');res.status(error.status??503).json({message:error.status===409?error.message:'Watchlist could not be prepared',code:error.code??'WATCHLIST_UNAVAILABLE'});}});
 router.post('/rpc/:name',async(req,res)=>{let client;try{const spec=rpcMap.get(req.params.name)??null;if(!spec)return res.status(404).json({message:'Unknown function',code:'PGRST202'});const claims=await identity(req);if(!claims&&!spec.anonymous)return res.status(401).json({message:'Sign in to continue',code:'AUTH_REQUIRED'});const body=req.body;if(!body||Array.isArray(body)||typeof body!=='object'||spec.required.some(k=>!Object.hasOwn(body,k))||Object.keys(body).some(k=>![...spec.required,...spec.optional].includes(k)))throw new DataRequestError('Invalid function arguments');const names=[...spec.required,...spec.optional].filter(k=>Object.hasOwn(body,k));
  client=await database.connect();await client.query('BEGIN');await client.query("SET LOCAL statement_timeout='8000ms'");await client.query(claims?'SET LOCAL ROLE authenticated':'SET LOCAL ROLE anon');await client.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify(claims??{})]);if(claims)await client.query('SELECT public.continua_session_guard()');
  // Both the function and argument identifiers come from the static allowlist map.
  const sql='SELECT public.'+spec.sqlName+'('+names.map((name,i)=>'"'+name+'" => $'+(i+1)).join(',')+')::text payload';const result=await client.query(sql,names.map(k=>body[k]));await client.query('COMMIT');res.type('json').send(result.rows[0].payload || 'null');
 }catch(error){if(error.code==='AUTH_UNAVAILABLE')res.set('Retry-After','5');if(client)await client.query('ROLLBACK');res.status(failureStatus(error)).json({message:'Function request could not complete',code:error.code??'REQUEST_REJECTED'});}finally{client?.release();}});
 router.all('/:table',async(req,res)=>{try{const claims=await identity(req);if(!claims&&!['GET','HEAD'].includes(req.method))return res.status(401).json({message:'Sign in to continue',code:'AUTH_REQUIRED'});const search=new URL(req.originalUrl,'https://owned.invalid').searchParams;const prefer=req.header('prefer')??'';const compiled=compileDataRequest({table:req.params.table,method:req.method,search,body:req.body,prefer});const result=await executeDataRequest(database,compiled,claims);if(compiled.mutation&&req.params.table==='portfolios'&&claims?.sub){clearSnapshotSyncCooldown(claims.sub);void syncRecordedPortfolioSnapshots(database,claims);}res.set('Content-Range',result.rows?'0-'+(result.rows-1)+'/'+(prefer.includes('count=exact')?result.count:'*'):'*/'+(prefer.includes('count=exact')?result.count:'0'));
  if(req.method==='HEAD')return res.status(200).end();if(compiled.mutation&&!compiled.representation)return res.status(req.method==='POST'?201:204).end();
  const single=/application\/vnd\.pgrst\.object\+json/i.test(req.header('accept')??'');if(single){if(result.rows!==1)return res.status(406).json({code:'PGRST116',details:'The result contains '+result.rows+' rows',message:'JSON object requested, multiple (or no) rows returned'});return res.type('json').send(result.json.slice(1,-1));}
  return res.status(req.method==='POST'?201:200).type('json').send(result.json);
 }catch(error){if(error.code==='AUTH_UNAVAILABLE')res.set('Retry-After','5');res.status(failureStatus(error)).json({message:error instanceof DataRequestError?error.message:'Data request could not complete',code:error.code??'REQUEST_REJECTED'});}});
 return router;
}
