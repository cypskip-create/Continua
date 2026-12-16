import crypto from 'node:crypto';
import { LRUCache } from 'lru-cache';
import { apiKeyRepository, hashApiKeyAsync } from '../storage/repositories/apiKeyRepository.js';
import { cache } from '../storage/cache.js';
import { logger } from '../monitoring/logger.js';
import {ApiError} from '../api/middleware/errorHandler.js';
let activeDerivations=0;
const derivationQueue=[];
// Per-process ephemeral HMAC key — never persisted, zero plaintext in memory/cache keys,
// and bounded to the same 30s revocation TTL as apikey-access cache entries.
const EPHEMERAL_HMAC_KEY = crypto.randomBytes(32);
const derivedHashCache = new LRUCache({ max: 256, ttl: 30_000 });
const inFlightDerivations = new Map();
function ephemeralFingerprint(presented) {
    return crypto.createHmac('sha256', EPHEMERAL_HMAC_KEY).update(presented).digest('hex');
}
async function deriveCredential(presented) {
    const fp = ephemeralFingerprint(presented);
    const cachedHash = derivedHashCache.get(fp);
    if (cachedHash) return cachedHash;
    const inflight = inFlightDerivations.get(fp);
    if (inflight) return inflight;
    if(activeDerivations>=2)await new Promise((resolve,reject)=>{
        if(derivationQueue.length>=32)reject(new ApiError(503,'Credential verification is busy. Retry shortly.'));
        else derivationQueue.push(resolve);
    });
    else activeDerivations++;
    const job = (async () => {
        try {
            const derived = await hashApiKeyAsync(presented);
            if (derived) derivedHashCache.set(fp, derived);
            return derived;
        } finally {
            inFlightDerivations.delete(fp);
            const next=derivationQueue.shift();if(next)next();else activeDerivations--;
        }
    })();
    inFlightDerivations.set(fp, job);
    return job;
}
// No plaintext credentials in cache keys. TTL still bounds revocation to 30 seconds.
export async function findApiKey(presented) {
    if(typeof presented!=='string'||!presented||Buffer.byteLength(presented)>512)return null;
    const hash=await deriveCredential(presented);
    return cache.getOrSet(`apikey-access:${hash}`, 30_000, () => apiKeyRepository.findActiveByHash(hash));
}
const touches = new LRUCache({ max: 1000, ttl: 60_000 });
export function recordApiKeyUse(id) {
    if (touches.has(id))
        return;
    // Reserve before starting the write: concurrent requests must not queue identical updates.
    touches.set(id, true);
    void apiKeyRepository.touchLastUsed(id).catch(() => {
        // Audit timestamp is best-effort, NOT authentication. Never crash the process
        // or include key material in diagnostics. Keep the cooldown during an outage.
        logger.warn('API-key usage timestamp unavailable; authentication remains enforced');
    });
}
