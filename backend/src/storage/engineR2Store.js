/**
 * Automatic Engine → Cloudflare R2 processed snapshot publisher & reader.
 * Compresses processed Engine outputs (quotes, market intelligence, news, screener,
 * fundamentals) with gzip and stores them in R2 under `processed/engine/` whenever
 * new data is ingested or recomputed. Uses SHA-256 fingerprinting to skip unchanged
 * uploads and in-memory LRU caching to eliminate redundant Neon Postgres reads.
 */
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { LRUCache } from "lru-cache";

const logger = {
    info: () => {},
    warn: (obj, msg) => {
        if (process.env.NODE_ENV !== "test") {
            console.warn(msg, obj?.err ?? "");
        }
    },
};

const BUCKET = process.env.R2_BUCKET || "continua-financial-documents";
const MAX_SNAPSHOT_BYTES = 4 * 1024 * 1024;
const MIN_PUBLISH_INTERVAL_MS = 5 * 60_000;

const readCache = new LRUCache({ max: 64, ttl: 5 * 60_000 });
const lastPublishedHash = new Map();
const lastPublishedAt = new Map();
let s3Runtime = null;

export function isEngineR2Configured() {
    return Boolean(
        process.env.R2_ACCOUNT_ID &&
        process.env.R2_ACCESS_KEY_ID &&
        process.env.R2_SECRET_ACCESS_KEY,
    );
}

async function getS3Runtime() {
    if (s3Runtime) return s3Runtime;
    if (!isEngineR2Configured()) return null;
    try {
        const sdk = await import("@aws-sdk/client-s3");
        const client = new sdk.S3Client({
            region: "auto",
            endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
            credentials: {
                accessKeyId: process.env.R2_ACCESS_KEY_ID,
                secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
            },
            maxAttempts: 2,
            requestChecksumCalculation: "WHEN_REQUIRED",
            responseChecksumValidation: "WHEN_REQUIRED",
        });
        s3Runtime = { client, PutObjectCommand: sdk.PutObjectCommand, GetObjectCommand: sdk.GetObjectCommand };
        return s3Runtime;
    } catch {
        return null;
    }
}

function sanitizeKey(name) {
    if (typeof name !== "string" || !/^[a-zA-Z0-9._-]{1,120}$/.test(name)) {
        throw new Error("Invalid Engine R2 snapshot key");
    }
    return `processed/engine/${name}.json.gz`;
}

/** Automatically publishes a processed Engine payload to Cloudflare R2 if changed. */
export async function publishEngineSnapshot(name, payload, { force = false } = {}) {
    const key = sanitizeKey(name);
    const wrapped = {
        schemaVersion: 1,
        kind: "engine-snapshot",
        key: name,
        updatedAt: new Date().toISOString(),
        data: payload,
    };
    const json = JSON.stringify(payload);
    const hash = createHash("sha256").update(json).digest("hex");
    // Always keep the local read cache hot even when R2 credentials are absent.
    readCache.set(key, wrapped);

    if (!force) {
        if (lastPublishedHash.get(key) === hash) {
            return { published: false, reason: "unchanged", key };
        }
        const prevTime = lastPublishedAt.get(key) ?? 0;
        if (Date.now() - prevTime < MIN_PUBLISH_INTERVAL_MS) {
            return { published: false, reason: "cooldown", key };
        }
    }

    const runtime = await getS3Runtime();
    if (!runtime) {
        return { published: false, reason: "r2-not-configured", key };
    }

    try {
        const compressed = gzipSync(Buffer.from(JSON.stringify(wrapped), "utf8"), { level: 6 });
        if (compressed.length > MAX_SNAPSHOT_BYTES) {
            logger.warn({ key, bytes: compressed.length }, "Engine R2 snapshot skipped (exceeds size limit)");
            return { published: false, reason: "oversized", key };
        }
        await runtime.client.send(
            new runtime.PutObjectCommand({
                Bucket: BUCKET,
                Key: key,
                Body: compressed,
                ContentType: "application/json",
                ContentEncoding: "gzip",
                Metadata: { sha256: hash },
            }),
            { abortSignal: AbortSignal.timeout(10_000) },
        );
        lastPublishedHash.set(key, hash);
        lastPublishedAt.set(key, Date.now());
        return { published: true, key, bytes: compressed.length, sha256: hash };
    } catch (err) {
        logger.warn({ key, err: err instanceof Error ? err.message : String(err) }, "Engine R2 snapshot publish skipped");
        return { published: false, reason: "upload-error", key };
    }
}

/** Reads a pre-processed Engine snapshot from memory or Cloudflare R2 without touching Neon. */
export async function readEngineSnapshot(name, maxAgeMs = 15 * 60_000) {
    const key = sanitizeKey(name);
    const cached = readCache.get(key);
    if (cached && Date.now() - Date.parse(cached.updatedAt) <= maxAgeMs) {
        return cached.data;
    }
    const runtime = await getS3Runtime();
    if (!runtime) return null;
    try {
        const res = await runtime.client.send(
            new runtime.GetObjectCommand({ Bucket: BUCKET, Key: key }),
            { abortSignal: AbortSignal.timeout(8_000) },
        );
        if (!res.Body) return null;
        const chunks = [];
        let size = 0;
        for await (const chunk of res.Body) {
            size += chunk.length;
            if (size > MAX_SNAPSHOT_BYTES) return null;
            chunks.push(Buffer.from(chunk));
        }
        const raw = gunzipSync(Buffer.concat(chunks), { maxOutputLength: MAX_SNAPSHOT_BYTES * 4 });
        const parsed = JSON.parse(raw.toString("utf8"));
        if (parsed?.schemaVersion !== 1 || parsed.kind !== "engine-snapshot") return null;
        readCache.set(key, parsed);
        if (Date.now() - Date.parse(parsed.updatedAt) <= maxAgeMs) {
            return parsed.data;
        }
        return null;
    } catch {
        return null;
    }
}
