/**
 * NSE-specific knowledge lives here and ONLY here — the generic crawler
 * (crawler/crawlSource.ts) has no idea this adapter exists.
 *
 * Based on actually fetching https://www.nse.co.ke/listed-company-announcements/
 * (2026-08-27): announcement titles are headings (h1-h4) immediately
 * followed by a link straight to a PDF under nse.co.ke/wp-content/uploads/
 * — there is no separate "announcement detail page" in between on this
 * listing, unlike the multi-step chain the original spec described as a
 * possibility. We pair each PDF link with its nearest PRECEDING heading
 * rather than hardcoding CSS classes, since WordPress markup/classes
 * weren't inspectable from here and the spec explicitly warns against
 * assuming a fixed structure (§11).
 *
 * Historical discovery follows real year/archive links exposed by the page
 * and optional `config.archiveUrls`, plus the publisher's live year-form
 * configuration and numbered pagination (2015 onward).
 */
import * as cheerio from "../../utils/htmlDom.js";
import { fetchWithRetry } from "../../crawler/httpClient.js";
import { isAllowedByRobots } from "../../crawler/robotsCheck.js";
import { sha256 } from "../../crawler/hash.js";
import { resolveUrl } from "../../crawler/urlNormalize.js";
import { storeRawArtifact } from "../../storage/rawStorage.js";
import { upsertArtifact } from "../../storage/rawArtifactsRepository.js";
import { getSource } from "../../storage/sourcesRepository.js";
import { logger } from "../../monitoring/logger.js";
import { extractPdfText } from "../../extraction/pdfText.js";
import { env } from "../../config/index.js";
import { archiveFormConfig, archivePageNumbers, archiveDocuments, archiveCategoryLinks, canonicalArchiveUrl } from "./archiveDiscovery.js";
import { archiveCheckpoint, completeArchivePage } from "../../storage/archiveCheckpointsRepository.js";
import { enqueueDocuments } from "../../storage/documentJobsRepository.js";
const ADAPTER_ID = "nse";
const CRAWLER_VERSION = "scraper-phase6-0.1.0";
const ANNOUNCEMENTS_URL = "https://www.nse.co.ke/listed-company-announcements/";
/** NSE's configured requestsPerSecond, if set in scraping.sources.config; falls back to the service default. */
async function getRequestsPerSecond() {
    const source = await getSource(ADAPTER_ID);
    return source?.config.requestsPerSecond ?? env.DEFAULT_REQUESTS_PER_SECOND;
}
function isPdfUrl(url) {
    return /\.pdf(\?|#|$)/i.test(url);
}
export function discoverArchiveLinks(html, pageUrl) {
    const $ = cheerio.load(html);
    const page = new URL(pageUrl);
    const links = new Set();
    $("a[href]").each((_, el) => {
        const label = $(el).text().trim();
        const href = $(el).attr("href");
        if (!href || !(/^(19|20)\d{2}$/.test(label) || /^(next|older|previous|\d+)\s*(page|[›»→])?$/i.test(label)))
            return;
        const resolved = resolveUrl(pageUrl, href);
        if (!resolved)
            return;
        const candidate = new URL(resolved);
        if (candidate.origin === page.origin && !candidate.hash && canonicalArchiveUrl(candidate.href) !== canonicalArchiveUrl(page.href))
            links.add(canonicalArchiveUrl(candidate.href));
    });
    return [...new Set([...links, ...archiveCategoryLinks(html, pageUrl)])];
}
export const nseAnnouncementsAdapter = {
    id: ADAPTER_ID,
    // pdf.js' fake worker is not concurrency-safe in this Node setup.
    documentConcurrency: 1,
    persistentBatchSize: 25,
    async discover() {
        const allowed = await isAllowedByRobots(ANNOUNCEMENTS_URL);
        if (!allowed) {
            logger.warn({ url: ANNOUNCEMENTS_URL }, "NSE announcements page disallowed by robots.txt — discover() returning nothing");
            return [];
        }
        const requestsPerSecond = await getRequestsPerSecond();
        const res = await fetchWithRetry(ANNOUNCEMENTS_URL, { requestsPerSecond });
        if (res.status >= 400) {
            throw new Error(`Failed to fetch NSE announcements page: HTTP ${res.status}`);
        }
        const html = res.body.toString("utf-8");
        const source = await getSource(ADAPTER_ID);
        const configuredArchives = Array.isArray(source?.config.archiveUrls)
            ? source.config.archiveUrls.filter((url) => typeof url === "string")
            : [];
        const officialArchive = (url) => {
            try {
                const u = new URL(url);
                return u.protocol === 'https:' && ['nse.co.ke', 'www.nse.co.ke'].includes(u.hostname) && !u.username && !u.password;
            }
            catch {
                return false;
            }
        };
        const archiveUrls = [...new Set([res.finalUrl, "https://www.nse.co.ke/press-releases/", "https://www.nse.co.ke/corporate-actions/", "https://www.nse.co.ke/", ...discoverArchiveLinks(html, res.finalUrl), ...configuredArchives].filter(officialArchive).map(canonicalArchiveUrl))];
        const visited = new Set();
        const docs = [];
        let pageBudget = 80;
        for (const archiveUrl of archiveUrls) {
            if (visited.has(archiveUrl))
                continue;
            if (visited.size >= 40)
                break; // Bounded historical crawl, never an unrestricted site walk.
            visited.add(archiveUrl);
            if (!(await isAllowedByRobots(archiveUrl)))
                continue;
            try {
                const archive = archiveUrl === res.finalUrl ? res : await fetchWithRetry(archiveUrl, { requestsPerSecond });
                if (archive.status < 400 && officialArchive(archive.finalUrl)) {
                    const archiveHtml = archive.body.toString('utf-8');
                    docs.push(...archiveDocuments(archiveHtml, archive.finalUrl));
                    const form = archiveFormConfig(archiveHtml);
                    if (form && await isAllowedByRobots(form.endpoint)) {
                        for (const year of form.years) {
                            if (pageBudget <= 0)
                                break;
                            try {
                                const checkpoint = await archiveCheckpoint(ADAPTER_ID, archive.finalUrl, Number(year));
                                const pages = [...checkpoint.pages];
                                const seenPages = new Set(checkpoint.completed_pages);
                                for (const page of pages) {
                                    if (seenPages.has(page))
                                        continue;
                                    if (pageBudget <= 0)
                                        break;
                                    pageBudget--;
                                    const result = await fetchWithRetry(form.endpoint, { requestsPerSecond,
                                        form: { action: "list_dwnlds", security: form.security, nse_id: form.category,
                                            tags: year, page: String(page), limit: form.limit, expiry: form.expiry } });
                                    if (result.status >= 400)
                                        throw new Error(`NSE ${year} page ${page}: HTTP ${result.status}`);
                                    const body = result.body.toString("utf8");
                                    if (body.trim() === "-1" || body.trim() === "0")
                                        throw new Error("NSE archive form expired or rejected; retry with fresh configuration");
                                    const pageDocs = archiveDocuments(body, archive.finalUrl, { archiveYear: Number(year), archivePage: page, category: form.category });
                                    await enqueueDocuments(ADAPTER_ID, pageDocs);
                                    docs.push(...pageDocs);
                                    const discoveredPages = archivePageNumbers(body);
                                    await completeArchivePage(ADAPTER_ID, archive.finalUrl, Number(year), page, discoveredPages);
                                    seenPages.add(page);
                                    for (const next of discoveredPages)
                                        if (!pages.includes(next))
                                            pages.push(next);
                                }
                            }
                            catch (err) {
                                // Failed pages remain uncompleted and are retried on the next crawl.
                                logger.warn({ archiveUrl, year, err }, "NSE archive year failed — retaining checkpoint and continuing other years");
                            }
                        }
                    }
                    for (const next of discoverArchiveLinks(archiveHtml, archive.finalUrl)) {
                        if (officialArchive(next) && !visited.has(next) && !archiveUrls.includes(next))
                            archiveUrls.push(next);
                    }
                }
            }
            catch (err) {
                logger.warn({ archiveUrl, err }, "NSE archive discovery failed — continuing with other categories");
            }
        }
        const uniqueDocs = [...new Map(docs.map((doc) => [doc.url, doc])).values()];
        logger.info({ count: uniqueDocs.length, archivePages: visited.size, remainingPageBudget: pageBudget }, "NSE discover() found publisher documents; publication requires extraction and validation");
        return uniqueDocs;
    },
    async fetch(document) {
        if (!(await isAllowedByRobots(document.url)))
            throw new Error("PDF disallowed by publisher robots.txt");
        const res = await fetchWithRetry(document.url, { requestsPerSecond: await getRequestsPerSecond() });
        if (res.status >= 400) {
            throw new Error(`Failed to fetch ${document.url}: HTTP ${res.status}`);
        }
        const contentType = res.headers.get("content-type");
        const bodyHash = sha256(res.body);
        const storagePath = await storeRawArtifact({
            sourceId: ADAPTER_ID,
            sha256: bodyHash,
            contentType,
            body: res.body,
        });
        const { artifact, isNew } = await upsertArtifact({
            sourceId: ADAPTER_ID,
            adapter: ADAPTER_ID,
            sha256: bodyHash,
            documentUrl: res.finalUrl,
            sourceUrl: document.discoveredFrom,
            contentType,
            sizeBytes: res.body.byteLength,
            storagePath,
            title: document.title ?? null,
            crawlerVersion: CRAWLER_VERSION,
            metadata: document.context ?? {},
        });
        return {
            document,
            sha256: bodyHash,
            contentType,
            sizeBytes: res.body.byteLength,
            storagePath,
            body: res.body,
            isNewArtifact: isNew,
            artifactId: artifact.id,
        };
    },
    async parse(fetched) {
        const isPdf = (fetched.contentType ?? "").includes("application/pdf") || isPdfUrl(fetched.document.url);
        if (!isPdf) {
            // Non-PDF document reached via this adapter (shouldn't normally
            // happen given discover() only returns PDF links, but don't crash
            // if NSE's markup changes) — flagged, not silently skipped.
            return {
                method: "html",
                confidence: null,
                text: null,
                tables: [],
                entity: { companyName: fetched.document.title ?? null, ticker: null, exchange: "NSE" },
                needsReview: true,
            };
        }
        const extraction = await extractPdfText(fetched.body);
        return {
            ...extraction,
            // Company name is whatever the source's own heading said — never
            // an inferred ticker (§12). Entity resolution happens downstream
            // in continua-data, not here.
            entity: { companyName: fetched.document.title ?? null, ticker: null, exchange: "NSE" },
        };
    },
};
