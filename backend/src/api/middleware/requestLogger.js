import { logger } from "../../monitoring/logger.js";
import {requestContext,safeRequestId,metrics} from '../../monitoring/observability.js';
import {releaseInfo} from '../../release.js';
import {performance} from 'node:perf_hooks';
// Fixed categories before route matching also cover rejected auth/data requests.
// Never log raw URLs, OAuth paths, query strings, bodies or user identifiers.
export function requestCategory(path) {
    const group = /^\/api\/v1\/(identity|data|functions|internal|admin|billing|engine|market|markets|stocks|securities|quotes|news|health|financials|companies|indices|instruments|historical|movers|research|sectors|statistics|price-history|valuation|backtest)(?:\/|$)/.exec(path)?.[1];
    return group ? `/api/v1/${group}/*` : 'other';
}
export function requestLogger(req, res, next) {
    const start = performance.now();
    const category = requestCategory(req.path);
    const candidate = req.get('X-Request-ID');
    const requestId = safeRequestId(candidate);
    const context={requestId,route:category,dependencies:{}};
    const temperature=process.uptime()<60?'startup':'warm';
    res.setHeader('X-Request-ID', requestId);
    const writeHead = res.writeHead;
    res.writeHead = function (...args) {
        if (!res.headersSent) {
            const totalMs = Math.max(0, Math.round((performance.now() - start) * 10) / 10);
            const parts = [`total;dur=${totalMs}`];
            for (const [dep, stats] of Object.entries(context.dependencies)) {
                const dur = Number(stats?.ms ?? stats?.totalMs);
                if (Number.isFinite(dur) && dur >= 0 && /^[a-z0-9_-]{1,24}$/i.test(dep)) {
                    parts.push(`${dep};dur=${Math.round(dur * 10) / 10}`);
                }
            }
            const existing = res.getHeader('Server-Timing');
            res.setHeader('Server-Timing', existing ? `${existing}, ${parts.join(', ')}` : parts.join(', '));
        }
        return writeHead.apply(this, args);
    };
    let bytes = 0;
    const write = res.write, end = res.end;
    const size = (chunk, encoding) => chunk == null || typeof chunk === 'function' ? 0 : typeof chunk === 'string' ? Buffer.byteLength(chunk, typeof encoding === 'string' ? encoding : undefined) : chunk.byteLength ?? 0;
    res.write = function (chunk, encoding, callback) { bytes += size(chunk, encoding); return write.apply(this, arguments); };
    res.end = function (chunk, encoding, callback) { bytes += size(chunk, encoding); return end.apply(this, arguments); };
    let finished=false;
    const finish=()=>{
        if(finished)return;finished=true;
        const ms=performance.now()-start,status=res.writableFinished?res.statusCode:499;
        const method=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].includes(req.method)?req.method:'OTHER';
        const requestBytes=Number(req.headers?.['content-length'])||0;
        metrics.record(`request:${category}:${method}:${temperature}`,ms,{failed:status>=500,timeout:status===504||(status>=500&&Object.values(context.dependencies).some(value=>value.timeouts>0)),requestBytes,responseBytes:bytes});
        const payload = {requestId,method,route:category,status,ms,responseBytes:bytes,declaredRequestBytes:requestBytes,
            temperature,revision:releaseInfo().revision,dependencies:context.dependencies};
        if (ms >= 1000) {
            logger.warn({...payload, slowRequest: true}, 'slow_request');
        } else {
            logger.info(payload, 'request');
        }
    };
    res.once('finish',finish);res.once('close',finish);
    requestContext.run(context,next);
}
