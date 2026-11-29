import { priceCollector } from "../collectors/priceCollector.js";
import { normalizePrice } from "../../normalization/prices/normalizePrice.js";
import { validateBatch } from "../validators/validate.js";
import { QuoteSchema } from "../validators/schemas.js";
import { pricesRepository } from "../../storage/repositories/pricesRepository.js";
import { cache, CacheKeys } from "../../storage/cache.js";
import { ingestionLogRepository } from "../../storage/repositories/ingestionLogRepository.js";
import { deadLetterRepository } from "../../storage/repositories/deadLetterRepository.js";
import { marketEventBus } from "../../streaming/pubsub.js";
import { logger } from "../../monitoring/logger.js";
const lastPersistedQuotes = new Map();
function quoteSignature(q) {
    return `${q.lastPrice}|${q.open}|${q.high}|${q.low}|${q.previousClose}|${q.volume}|${q.marketCap ?? ''}|${q.timestamp}`;
}
export async function runPriceIngestion(adapter, symbols = []) {
    const startedAt = new Date().toISOString();
    const errors = [];
    let accepted = [];
    let changed = [];
    try {
        const raw = await priceCollector.collectQuotes(adapter, symbols);
        const normalized = raw.map(normalizePrice);
        const { valid: validShapes, rejected } = validateBatch(QuoteSchema, normalized);
        for (const r of rejected) {
            errors.push(`Quote rejected: ${JSON.stringify(r.issues)}`);
            await deadLetterRepository.record({
                exchange: adapter.exchange, dataset: "price",
                symbol: r.record?.symbol ?? null, payload: r.record,
                error: r.issues.map((i) => `${i.path}: ${i.message}`).join("; "),
            });
        }
        const validSymbols = new Set(validShapes.map((v) => v.securityId));
        const valid = normalized.filter((q) => validSymbols.has(q.securityId));
        for (const quote of valid) {
            accepted.push(quote);
            const sig = quoteSignature(quote);
            if (lastPersistedQuotes.get(quote.securityId) !== sig) {
                changed.push(quote);
            }
        }
        if (changed.length > 0) {
            await pricesRepository.upsertQuotesBatch(changed);
            for (const q of changed) {
                lastPersistedQuotes.set(q.securityId, quoteSignature(q));
                await cache.set(CacheKeys.quote(q.exchange, q.symbol), q, 30_000);
                marketEventBus.publishQuote(q);
            }
        }
        else {
            // Keep warm memory cache alive without writing unchanged ticks to Neon.
            for (const q of accepted) {
                await cache.set(CacheKeys.quote(q.exchange, q.symbol), q, 30_000);
            }
        }
    }
    catch (err) {
        errors.push(`Price collection failed: ${String(err)}`);
        await deadLetterRepository.record({
            exchange: adapter.exchange, dataset: "price", symbol: null,
            payload: { symbols }, error: String(err),
        });
    }
    // Only write ingestion_logs when quotes actually changed or an error occurred
    // to avoid spamming Neon with empty 30-second log writes.
    if (changed.length > 0 || errors.length > 0) {
        await ingestionLogRepository.log({
            exchange: adapter.exchange, dataset: "price",
            status: errors.length === 0 ? "success" : (accepted.length > 0 ? "partial" : "failed"),
            recordCount: changed.length, errorCount: errors.length,
            startedAt, finishedAt: new Date().toISOString(),
            errors: errors.length ? errors.slice(0, 20) : undefined,
        });
    }
    if (errors.length)
        logger.warn({ exchange: adapter.exchange, errorCount: errors.length }, "Price ingestion completed with errors");
}
