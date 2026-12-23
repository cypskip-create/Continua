import {browserErrorReport,browserVitalsReport} from './telemetry.mjs';
import {ownedIdentity} from './identity.mjs';
import {scheduledMaintenance} from './maintenance.mjs';
import {privateEvents} from './private-events.mjs';
import {session} from './session.mjs';
import {reportPolicy,cspReport} from './browser-security.mjs';
const security={"X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Strict-Transport-Security":"max-age=31536000","Permissions-Policy":"camera=(self), microphone=(self), geolocation=()","Content-Security-Policy":"frame-ancestors 'none'; base-uri 'self'; object-src 'none'"};
export const publicTtl=path=>{
 if(/^\/api\/v1\/(?:quotes(?:\/[A-Z0-9.-]{1,20})?|indices|companies\/[A-Z0-9.-]{1,20}\/snapshot)$/.test(path))return 5;
 if(/^\/api\/v1\/(?:instruments|sectors|movers|sparklines|historical\/sparklines|market-research\/(?:intelligence|records|earnings|scanner))$/.test(path))return 60;
 if(/^\/api\/v1\/(?:news(?:\/[A-Z0-9.-]{1,20})?|announcements(?:\/[A-Z0-9.-]{1,20})?|screener(?:\/presets)?)$/.test(path))return 120;
 if(/^\/api\/v1\/(?:price-history\/batch|(?:historical|price-history|financials|ratios|company|companies|indicators|statistics|research)\/[A-Z0-9.-]{1,20}(?:\/(?:signals|patterns|summary))?)$/.test(path))return 180;
 return 0;
};
const publicAllowedParams=path=>{
 if(path==='/api/v1/quotes')return ['exchange','symbols'];
 if(path==='/api/v1/price-history/batch')return ['exchange','symbols','from','to'];
 if(path==='/api/v1/sparklines'||path==='/api/v1/historical/sparklines')return ['exchange','symbols','points'];
 if(path==='/api/v1/movers'||path.startsWith('/api/v1/announcements'))return ['exchange','limit'];
 if(path.startsWith('/api/v1/news'))return ['exchange','category','limit'];
 if(path==='/api/v1/screener')return ['exchange','sector','search','preset','minPrice','maxPrice','minMarketCap','maxMarketCap','minPe','maxPe','minPb','maxPb','minRoe','minRoa','minNetMargin','maxDebtToEquity','minCurrentRatio','minDividendYield','maxDividendYield','minChangePercent','maxChangePercent','minVolume','minMomentum3m','minAfriScore','sortBy','sortDirection','limit'];
 if(path.startsWith('/api/v1/historical/')||path.startsWith('/api/v1/price-history/'))return ['exchange','interval','from','to'];
 if(path.startsWith('/api/v1/financials/'))return ['exchange','periodType','limit'];
 if(path.startsWith('/api/v1/indicators/'))return ['exchange','type','period','fast','slow','signal','width','mult','step','maxStep','tenkan','kijun','senkouB','m1','m2','stochPeriod','adxPeriod','from','to'];
 return ['exchange'];
};
export function publicCacheKey(request,env){
 if(env.PUBLIC_EDGE_CACHE!=='true'||request.method!=='GET'||request.url.length>4096)return null;
 // No user/auth/session headers participate in a shared public cache.
 if(['X-User-Token','X-Supabase-Key','Authorization','Cookie'].some(name=>request.headers.has(name)))return null;
 const url=new URL(request.url),ttl=publicTtl(url.pathname);
 if(!ttl)return null;
 const allowed=publicAllowedParams(url.pathname);
 for(const name of url.searchParams.keys())if(!allowed.includes(name)||url.searchParams.getAll(name).length!==1)return null;
 url.searchParams.sort();return {key:new Request(url.toString(),{method:'GET'}),ttl};
}
export function upstreamUrl(requestUrl,origin){
 const input=new URL(requestUrl),upstream=new URL(origin);
 if(upstream.protocol!=='https:'||upstream.username||upstream.password||upstream.pathname!=='/'||upstream.search||upstream.hash)throw new Error('Invalid upstream origin');
 let decoded;try{decoded=decodeURIComponent(input.pathname);}catch{throw new Error('Invalid route encoding');}
 if(!input.pathname.startsWith('/api/v1/')||/%(?:2f|5c|25|00)/i.test(input.pathname)||/\/(?:admin|internal)(?:\/|$)|\/billing\/paystack\/webhook/i.test(decoded))throw new Error('Restricted gateway route');
 upstream.pathname=input.pathname;upstream.search=input.search;return upstream;
}
export async function boundedBody(request,max=512*1024){
 if(!request.body)return undefined;
 const reader=request.body.getReader(),chunks=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw new Error('Request too large');}chunks.push(value);}
 const body=new Uint8Array(size);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.byteLength;}return body;
}
function reply(body,status=200){return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...security}});}
import {media} from './media.mjs';
const worker={scheduled:scheduledMaintenance,async fetch(request,env,ctx){
 if(env.MIGRATION_WRITE_FREEZE==='true'&&new URL(request.url).pathname.startsWith('/api/'))return new Response(JSON.stringify({error:'Continua is completing a database migration. Please retry shortly.',code:'MIGRATION_MAINTENANCE'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'60',...security}});
 const url=new URL(request.url),id=request.headers.get('X-Request-ID');
 const telemetry=await browserErrorReport(request,env);if(telemetry)return telemetry;
 const vitals=await browserVitalsReport(request,env);if(vitals)return vitals;
 const eventsResponse=await privateEvents(request,env);if(eventsResponse)return eventsResponse;
 const identityResponse=await ownedIdentity(request,env);if(identityResponse)return identityResponse;
 if(url.pathname.startsWith('/api/session/'))return reply({error:'Legacy identity route unavailable'},410);
 const sessionResponse=await session(request,env);if(sessionResponse)return sessionResponse;
 const reportResponse=await cspReport(request,env);if(reportResponse)return reportResponse;
 const mediaResponse=await media(request,env,security);if(mediaResponse)return mediaResponse;
 if(!url.pathname.startsWith('/api/')) {
  const asset=await env.ASSETS.fetch(request),headers=new Headers(asset.headers);
  for(const [name,value]of Object.entries(security))headers.set(name,value);
  headers.set('Content-Security-Policy-Report-Only',reportPolicy);
  // Auth and checkout HTML must never be retained as a user-specific document.
  if(url.pathname==='/release.json'||/^\/(?:checkout|auth)(?:\/|$)/.test(url.pathname))headers.set('Cache-Control','no-store');
  else if(url.pathname.startsWith('/assets/'))headers.set('Cache-Control','public, max-age=31536000, immutable');
  else if(/^text\/html(?:;|$)/i.test(headers.get('Content-Type')??'')||!url.pathname.includes('.'))headers.set('Cache-Control','no-cache, must-revalidate');
  return new Response(asset.body,{status:asset.status,headers});
 }
 if(!['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(request.method))return reply({error:'Method not allowed'},405);
 const origin=request.headers.get('Origin');
 if(origin&&origin!==url.origin)return reply({error:'Origin not allowed'},403);
 if(request.headers.get('Sec-Fetch-Site')==='cross-site')return reply({error:'Cross-site request not allowed'},403);
 if(['POST','PUT','PATCH'].includes(request.method)&&!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))return reply({error:'JSON content type required'},415);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':url.origin,'Access-Control-Allow-Methods':'GET, HEAD, POST, PUT, PATCH, DELETE','Access-Control-Allow-Headers':'Content-Type, X-User-Token, X-API-Key','Cache-Control':'no-store',...security}});
 let target;try{target=upstreamUrl(url,env.BACKEND_ORIGIN);}catch{return reply({error:'Route unavailable'},404);}
 const limiter=url.pathname.startsWith('/api/v1/billing/')?env.PAYMENT_RATE_LIMIT:env.EDGE_RATE_LIMIT;
 if(limiter){const key=request.headers.get('CF-Connecting-IP');if(!key)return reply({error:'Client identity unavailable'},403);const result=await limiter.limit({key});if(!result.success)return new Response(JSON.stringify({error:'Too many requests'}),{status:429,headers:{'Content-Type':'application/json','Retry-After':'60','Cache-Control':'no-store',...security}});}
 const headers=new Headers();
 for(const name of ['Content-Type','Accept','X-User-Token','If-None-Match','Prefer']){const value=request.headers.get(name);if(value)headers.set(name,value);}
 if(env.BACKEND_API_KEY)headers.set('X-API-Key',env.BACKEND_API_KEY);else return reply({error:'Gateway credentials not configured'},503);
 if(env.EDGE_ORIGIN_SECRET){
  const ip=request.headers.get('CF-Connecting-IP');
  if(typeof env.EDGE_ORIGIN_SECRET!=='string'||env.EDGE_ORIGIN_SECRET.length<32||env.EDGE_ORIGIN_SECRET.length>512||env.EDGE_ORIGIN_SECRET.trim()!==env.EDGE_ORIGIN_SECRET||!ip||ip.length>64)return reply({error:'Gateway identity not configured'},503);
  headers.set('X-Continua-Edge-Secret',env.EDGE_ORIGIN_SECRET);
  headers.set('X-Continua-Client-IP',ip);
 }
 const publicCache=publicCacheKey(request,env),cache=publicCache&&globalThis.caches?.default;
 if(cache){
  try{const hit=await cache.match(publicCache.key);if(hit){const out=new Headers(hit.headers);for(const [name,value]of Object.entries(security))out.set(name,value);out.set('Cache-Control','no-store');out.set('X-Request-ID',id);out.set('X-Continua-Edge-Cache','HIT');return new Response(hit.body,{status:200,headers:out});}}catch{/* Cache failure must not break public reads. */}
 }
 headers.set('X-Request-ID',id);
 let body;try{body=await boundedBody(request);}catch{return reply({error:'Request too large'},413);}
 const started=Date.now();let response;
 try{response=await fetch(target,{method:request.method,headers,body,redirect:'manual',signal:AbortSignal.timeout(60000)});}catch{return reply({error:'Upstream unavailable',requestId:id},502);}
 // Only exact public market-data paths can be cached; errors, cookies, personal
 // sessions, portfolios, subscriptions and payment verification never are.
 const safeVary=(response.headers.get('Vary')??'').split(',').every(value=>['','origin','accept-encoding'].includes(value.trim().toLowerCase()));
 if(cache&&response.status===200&&!response.headers.has('Set-Cookie')&&safeVary&&/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type')??'')){
  const copy=response.clone(),storedHeaders=new Headers(copy.headers);
  storedHeaders.set('Cache-Control',`public, max-age=${publicCache.ttl}`);storedHeaders.delete('X-Request-ID');storedHeaders.delete('Server-Timing');
  const storing=cache.put(publicCache.key,new Response(copy.body,{status:200,headers:storedHeaders})).catch(()=>{});
  if(ctx?.waitUntil)ctx.waitUntil(storing);else await storing;
 }
 const out=new Headers(response.headers);for(const [name,value]of Object.entries(security))out.set(name,value);
 out.delete('Set-Cookie');out.delete('Location');out.set('Cache-Control','no-store');out.set('X-Request-ID',id);out.set('Server-Timing',`upstream;dur=${Date.now()-started}`);
 if(publicCache)out.set('X-Continua-Edge-Cache',cache?'MISS':'UNAVAILABLE');
 if(response.status>=300&&response.status<400&&response.status!==304)return reply({error:'Unexpected upstream redirect',requestId:id},502);
 return new Response(response.body,{status:response.status,headers:out});
}};

let logMinute=-1,logCount=0;
export default {scheduled:scheduledMaintenance,async fetch(request,env,ctx){
 const id=crypto.randomUUID(),headers=new Headers(request.headers);headers.set('X-Request-ID',id);
 const correlated=new Request(request,{headers}),start=Date.now();
 let response;
 try{response=await worker.fetch(correlated,env,ctx);}catch{response=reply({error:'Gateway unavailable',requestId:id},502);}
 const out=new Headers(response.headers);out.set('X-Request-ID',id);if(env.CF_VERSION_METADATA?.id)out.set('X-Continua-Worker-Version',env.CF_VERSION_METADATA.id);
 const minute=Math.floor(Date.now()/60000);if(minute!==logMinute){logMinute=minute;logCount=0;}
 if(logCount<60&&(response.status>=500||Math.random()<.01)){
  logCount++;
  const path=new URL(request.url).pathname;
  const route=path.startsWith('/api/v1/identity/')||path.startsWith('/api/auth/')?'auth':/^\/api\/v1\/(engine|data|functions|billing|health)(?:\/|$)/.exec(path)?.[1]??(path.startsWith('/api/')?'market':'asset');
  console.info(JSON.stringify({event:'edge_request',requestId:id,route,status:response.status,ms:Date.now()-start,revision:env.CF_VERSION_METADATA?.id??null,sampling:'errors and 1% success; max 60/min/isolate'}));
 }
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers:out});
}};
