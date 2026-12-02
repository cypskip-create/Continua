import { describe, it, expect } from "vitest";
import express from "express";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { responseCompression } from "../src/api/middleware/compression.js";

async function startTestApp() {
  const app = express();
  app.use(responseCompression({ threshold: 128 }));
  app.get("/large-json", (_req, res) => {
    res.json({ items: Array.from({ length: 40 }, (_, i) => ({ symbol: `NSE${i}`, name: "Kenyan Equity Security", price: 100 + i })) });
  });
  app.get("/tiny-json", (_req, res) => {
    res.json({ ok: true });
  });
  app.get("/stream", (_req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.write("data: hello\n\n");
    res.end();
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

describe("responseCompression middleware", () => {
  it("compresses JSON responses with Brotli when accepted and sets Vary", async () => {
    const { baseUrl, close } = await startTestApp();
    try {
      const res = await fetch(`${baseUrl}/large-json`, {
        headers: { "Accept-Encoding": "br, gzip" },
        // Node fetch auto-decompresses unless we inspect raw via http, so use raw http or check header
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-encoding")).toBe("br");
      expect(res.headers.get("vary")).toContain("Accept-Encoding");
      const json = await res.json();
      expect(json.items).toHaveLength(40);
    } finally {
      await close();
    }
  });

  it("falls back to gzip when only gzip is accepted and skips tiny payloads", async () => {
    const { baseUrl, close } = await startTestApp();
    try {
      const gzRes = await fetch(`${baseUrl}/large-json`, {
        headers: { "Accept-Encoding": "gzip" },
      });
      expect(gzRes.headers.get("content-encoding")).toBe("gzip");
      expect(gzRes.headers.get("vary")).toContain("Accept-Encoding");
      const json = await gzRes.json();
      expect(json.items).toHaveLength(40);

      const tinyRes = await fetch(`${baseUrl}/tiny-json`, {
        headers: { "Accept-Encoding": "br, gzip" },
      });
      expect(tinyRes.headers.get("content-encoding")).toBeNull();
      expect(await tinyRes.json()).toEqual({ ok: true });
    } finally {
      await close();
    }
  });

  it("never buffers or compresses text/event-stream responses", async () => {
    const { baseUrl, close } = await startTestApp();
    try {
      const res = await fetch(`${baseUrl}/stream`, {
        headers: { "Accept-Encoding": "br, gzip" },
      });
      expect(res.headers.get("content-encoding")).toBeNull();
      expect(await res.text()).toContain("data: hello");
    } finally {
      await close();
    }
  });

  it("produces valid brotli and gzip bytes for raw sockets", async () => {
    const { baseUrl, close } = await startTestApp();
    const http = await import("node:http");
    try {
      const fetchRaw = (encoding) =>
        new Promise((resolve, reject) => {
          http.get(`${baseUrl}/large-json`, { headers: { "Accept-Encoding": encoding } }, (res) => {
            const chunks = [];
            res.on("data", (c) => chunks.push(c));
            res.on("end", () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
          }).on("error", reject);
        });
      const br = await fetchRaw("br");
      expect(br.headers["content-encoding"]).toBe("br");
      expect(JSON.parse(brotliDecompressSync(br.body).toString("utf8")).items).toHaveLength(40);

      const gz = await fetchRaw("gzip");
      expect(gz.headers["content-encoding"]).toBe("gzip");
      expect(JSON.parse(gunzipSync(gz.body).toString("utf8")).items).toHaveLength(40);
    } finally {
      await close();
    }
  });
});
