import { brotliCompress, gzip, constants as zlibConstants } from "node:zlib";
import { promisify } from "node:util";

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

const COMPRESSIBLE_CONTENT_TYPE = /^(?:text\/|application\/(?:json|javascript|xml|xhtml\+xml|ld\+json)|image\/svg\+xml)/i;
const SKIP_CONTENT_TYPE = /^text\/event-stream/i;
const MIN_COMPRESS_BYTES = 1024;

function chooseEncoding(acceptEncoding) {
  if (typeof acceptEncoding !== "string" || !acceptEncoding) return null;
  const lower = acceptEncoding.toLowerCase();
  // Respect explicit q=0 opt-outs
  if (/\bbr\b(?!\s*;\s*q=0(?:\.0+)?\b)/.test(lower)) return "br";
  if (/\bgzip\b(?!\s*;\s*q=0(?:\.0+)?\b)/.test(lower)) return "gzip";
  return null;
}

/**
 * Native zero-dependency Brotli / Gzip response compression middleware.
 * Compresses JSON/text responses >= 1 KB, skips SSE/streaming and already-compressed media,
 * and always appends Vary: Accept-Encoding on compressible responses.
 */
export function responseCompression({ threshold = MIN_COMPRESS_BYTES } = {}) {
  return function compressionMiddleware(req, res, next) {
    if (req.method === "HEAD" || req.headers.upgrade) {
      next();
      return;
    }

    const encoding = chooseEncoding(req.headers["accept-encoding"]);
    if (!encoding) {
      next();
      return;
    }

    const originalEnd = res.end.bind(res);
    const originalWrite = res.write.bind(res);
    let streamed = false;

    res.write = function wrappedWrite(...args) {
      streamed = true;
      return originalWrite(...args);
    };

    res.end = function wrappedEnd(chunk, chunkEncoding, callback) {
      if (typeof chunk === "function") {
        callback = chunk;
        chunk = undefined;
        chunkEncoding = undefined;
      } else if (typeof chunkEncoding === "function") {
        callback = chunkEncoding;
        chunkEncoding = undefined;
      }

      // Never buffer multi-chunk streams, SSE, empty responses, or already-encoded responses.
      const contentType = String(res.getHeader("Content-Type") ?? "");
      if (
        streamed ||
        res.headersSent ||
        res.statusCode === 204 ||
        res.statusCode === 304 ||
        res.getHeader("Content-Encoding") ||
        SKIP_CONTENT_TYPE.test(contentType) ||
        !COMPRESSIBLE_CONTENT_TYPE.test(contentType) ||
        chunk == null
      ) {
        return originalEnd(chunk, chunkEncoding, callback);
      }

      const buffer = Buffer.isBuffer(chunk)
        ? chunk
        : typeof chunk === "string"
          ? Buffer.from(chunk, typeof chunkEncoding === "string" ? chunkEncoding : "utf8")
          : chunk instanceof Uint8Array
            ? Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
            : null;

      if (!buffer || buffer.byteLength < threshold) {
        return originalEnd(chunk, chunkEncoding, callback);
      }

      const existingVary = res.getHeader("Vary");
      if (!existingVary) {
        res.setHeader("Vary", "Accept-Encoding");
      } else if (!String(existingVary).toLowerCase().includes("accept-encoding")) {
        res.setHeader("Vary", `${existingVary}, Accept-Encoding`);
      }

      const compress =
        encoding === "br"
          ? brotliAsync(buffer, {
              params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 },
            })
          : gzipAsync(buffer, { level: 6 });

      compress
        .then((compressed) => {
          if (res.headersSent || res.destroyed) return;
          if (compressed.byteLength >= buffer.byteLength) {
            originalEnd(buffer, undefined, callback);
            return;
          }
          res.setHeader("Content-Encoding", encoding);
          res.setHeader("Content-Length", String(compressed.byteLength));
          originalEnd(compressed, undefined, callback);
        })
        .catch(() => {
          if (!res.headersSent && !res.destroyed) {
            originalEnd(buffer, undefined, callback);
          }
        });

      return res;
    };

    next();
  };
}
