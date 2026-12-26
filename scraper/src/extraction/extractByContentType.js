/**
 * Single place that knows how to turn raw bytes + a content type into an
 * extraction, shared by reprocessArtifact.ts (manual, one artifact at a
 * time) and extractionSweep.ts (automatic, batch). Previously this logic
 * was duplicated inline in reprocessArtifact.ts — pulling it out here
 * means a fix to how a content type is handled applies to both paths
 * instead of silently drifting apart.
 *
 * Returns null for a content type nothing here knows how to handle,
 * rather than throwing — callers decide whether "unsupported" is an
 * error (reprocessArtifact.ts, where the caller named this artifact
 * specifically) or something to skip quietly (extractionSweep.ts, which
 * will hit plenty of images/CSS/etc. it was never meant to parse).
 */
import { extractPdfText, PDF_PARSER_VERSION } from "./pdfText.js";
import { extractArticleBodyText } from "./articleBodyText.js";
import { extractHtmlFinancialTables } from "./htmlFinancialTables.js";
import { extractNseIndexSummary } from "./nseIndexSummary.js";
import { extractTablesFromText } from "./tableExtract.js";
import * as cheerio from "../utils/htmlDom.js";
const MIN_USABLE_HTML_TEXT_LENGTH = 100;

function parseDelimitedText(raw, delimiter) {
    const lines = raw.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return [];
    const splitRow = (line) => {
        if (delimiter === "\t") return line.split("\t").map((c) => c.trim());
        const out = [];
        let cur = "";
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
                if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
                else inQuotes = !inQuotes;
            } else if (ch === "," && !inQuotes) {
                out.push(cur.trim());
                cur = "";
            } else {
                cur += ch;
            }
        }
        out.push(cur.trim());
        return out;
    };
    const header = splitRow(lines[0]);
    if (header.length < 2) return [];
    const rows = [];
    for (const line of lines.slice(1, 2001)) {
        const cols = splitRow(line);
        if (cols.length < 2 || !cols[0]) continue;
        rows.push({ label: cols[0], values: cols.slice(1) });
    }
    if (!rows.length) return [];
    return [{ title: null, headerLine: header.join(" | "), columns: header, rows, method: "delimited_table_v1", confidence: 0.85 }];
}

function extractJsonDocument(raw) {
    try {
        const parsed = JSON.parse(raw);
        const tables = [];
        const list = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.data)
                ? parsed.data
                : Array.isArray(parsed?.results)
                    ? parsed.results
                    : Array.isArray(parsed?.items)
                        ? parsed.items
                        : null;
        if (list && list.length >= 2 && typeof list[0] === "object" && list[0] !== null) {
            const keys = Object.keys(list[0]).slice(0, 24);
            if (keys.length >= 2) {
                const rows = list.slice(0, 1000).map((item) => ({
                    label: String(item?.[keys[0]] ?? ""),
                    values: keys.slice(1).map((k) => (item?.[k] == null ? "" : String(item[k]))),
                })).filter((r) => r.label);
                if (rows.length) {
                    tables.push({ title: null, headerLine: keys.join(" | "), columns: keys, rows, method: "json_records_v1", confidence: 0.9 });
                }
            }
        }
        const text = raw.length <= 200_000 ? raw : raw.slice(0, 200_000);
        return { method: "json", confidence: tables.length ? 0.9 : 0.65, text, tables, needsReview: tables.length > 0 };
    } catch {
        return null;
    }
}

function extractXmlOrFeed(raw) {
    const $ = cheerio.load(raw, { xmlMode: true });
    const entries = [];
    $("item, entry").each((_, el) => {
        const title = $(el).find("title").first().text().trim();
        const link = $(el).find("link").first().text().trim() || $(el).find("link").first().attr("href") || "";
        const summary = $(el).find("description, summary").first().text().replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        const pubDate = $(el).find("pubDate, published, updated").first().text().trim();
        if (title) entries.push({ title, url: link || null, summary: summary.slice(0, 1000), publishedAtRaw: pubDate || null });
    });
    const tables = entries.length ? [{ kind: "publisher_news", entries: entries.slice(0, 200), method: "xml_feed_v1", confidence: 0.85 }] : [];
    const text = entries.map((e) => `${e.title}${e.summary ? ` — ${e.summary}` : ""}`).join("\n\n") || $("body").text().trim();
    return { method: "xml_feed", confidence: entries.length ? 0.85 : 0.4, text: text || null, tables, needsReview: false };
}

export async function extractByContentType(contentType, body) {
    const type = (contentType ?? "").toLowerCase();
    if (type.includes("application/pdf")) {
        const result = await extractPdfText(body);
        return {
            parserVersion: PDF_PARSER_VERSION,
            method: result.method,
            confidence: result.confidence,
            text: result.text,
            tables: result.tables,
            needsReview: result.needsReview,
        };
    }
    if (type.includes("text/html") || type.includes("application/xhtml")) {
        const html = body.toString("utf-8");
        const tables = extractHtmlFinancialTables(html);
        const indices = extractNseIndexSummary(html);
        const text = extractArticleBodyText(html);
        const looksUsable = text.length >= MIN_USABLE_HTML_TEXT_LENGTH;
        return {
            method: "html",
            confidence: looksUsable ? 0.6 : 0.1,
            text: looksUsable ? text : null,
            tables: [...tables, ...indices],
            needsReview: tables.length > 0 || (!looksUsable && indices.length === 0),
        };
    }
    if (type.includes("text/csv") || type.includes("application/csv") || type.includes("tab-separated-values")) {
        const raw = body.toString("utf-8");
        const delimiter = type.includes("tab-separated") ? "\t" : ",";
        const tables = parseDelimitedText(raw, delimiter);
        return {
            method: "delimited",
            confidence: tables.length ? 0.85 : 0.2,
            text: raw.slice(0, 200_000) || null,
            tables,
            needsReview: tables.length > 0,
        };
    }
    if (type.includes("application/json") || type.includes("application/ld+json")) {
        return extractJsonDocument(body.toString("utf-8"));
    }
    if (type.includes("xml") || type.includes("rss") || type.includes("atom")) {
        return extractXmlOrFeed(body.toString("utf-8"));
    }
    if (type.includes("text/plain")) {
        const raw = body.toString("utf-8").trim();
        const tables = extractTablesFromText(raw);
        return {
            method: "plain_text",
            confidence: tables.length ? 0.7 : raw.length >= MIN_USABLE_HTML_TEXT_LENGTH ? 0.55 : 0.15,
            text: raw || null,
            tables,
            needsReview: tables.length > 0,
        };
    }
    return null;
}
