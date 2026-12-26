/**
 * On-demand full-article content resolver & HTML extractor for Continua News.
 * Ensures in-app news reading returns full story prose (not just 400-char RSS
 * excerpts) by checking cached RSS full bodies, JSON-LD NewsArticle payloads,
 * semantic publisher containers, and paragraph-density extraction.
 */
import dns from "node:dns/promises";
import net from "node:net";
import * as cheerio from "../../utils/htmlDom.js";
import { cache } from "../../storage/cache.js";
import { cleanArticleContent, canonicalNewsUrl, normalizeNewsHeadline } from "../../domain/newsQuality.js";
import { logger } from "../../monitoring/logger.js";

const FULL_ARTICLE_TTL_MS = 12 * 60 * 60_000;
const NEGATIVE_COOLDOWN_MS = 90_000;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_HTML_BYTES = 1_500_000;
const MAX_REDIRECTS = 3;
const MIN_SUFFICIENT_CONTENT_CHARS = 500;

const FETCH_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; ContinuaReader/1.0; +https://continua.app)",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-KE,en-GB;q=0.9,en;q=0.8",
};
const BROWSER_FALLBACK_HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-KE,en-GB;q=0.9,en;q=0.8",
    "Cache-Control": "no-cache",
};

const BOILERPLATE_PATTERNS = [
    /^(read also|also read|related|more on this|see also|trending now|recommended)\s*[:\-–]/i,
    /^(follow us|join our|subscribe to|sign up for|get the latest|download the|share this|click here)/i,
    /^(copyright\s*©|all rights reserved|terms of service|privacy policy)/i,
    /^(tags|filed under|posted in|advertisement|sponsored content)\s*[:\-–]?$/i,
    /^by [a-z.'-]+(?: [a-z.'-]+){0,6}(?: \|)? \d{1,2} [a-z]+ \d{4}$/i,
];

const NOISE_SELECTORS = [
    "script", "style", "noscript", "iframe", "svg", "canvas", "form", "button",
    "nav", "header", "footer", "aside", "figcaption",
    "[role='navigation']", "[role='banner']", "[role='contentinfo']", "[aria-hidden='true']",
    ".related", ".related-posts", ".related-articles", ".more-stories", ".read-more",
    ".share", ".share-buttons", ".social", ".social-share", ".newsletter", ".subscribe",
    ".subscription", ".paywall-prompt", ".ad", ".ads", ".advert", ".advertisement",
    ".google-auto-placed", ".adsbygoogle", ".comments", "#comments", ".comment-respond",
    ".author-bio", ".author-box", ".breadcrumb", ".breadcrumbs", ".tags", ".post-tags",
    ".wp-block-embed", ".jp-relatedposts", ".sharedaddy", ".yarpp-related",
].join(", ");

const CONTENT_SELECTORS = [
    "[itemprop='articleBody']",
    ".article-body",
    ".article__body",
    ".article-content",
    ".article__content",
    ".article-text",
    ".article__text",
    ".story-body",
    ".story-content",
    ".story__content",
    ".entry-content",
    ".entry-body",
    ".post-content",
    ".wp-block-post-content",
    ".td-post-content",
    ".tdb-block-inner .tdb-block-content",
    ".field-name-body",
    ".single-post-content",
    ".single-article-content",
    ".single-content",
    ".content-body",
    ".news-content",
    ".post-body",
    "article",
    "main",
];

function isPrivateIp(ip) {
    if (!net.isIP(ip)) return true;
    if (ip === "::1" || ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("::ffff:127.") || ip.startsWith("::ffff:10.") || ip.startsWith("::ffff:192.168.") || ip.startsWith("::ffff:169.254.")) {
        return true;
    }
    const parts = ip.split(".").map(Number);
    if (parts.length === 4) {
        const [a, b] = parts;
        if (a === 0 || a === 10 || a === 127) return true;
        if (a === 169 && b === 254) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 192 && b === 168) return true;
        if (a === 100 && b >= 64 && b <= 127) return true;
    }
    return false;
}

function isSafePublicHttpUrl(rawUrl) {
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
        if (parsed.username || parsed.password) return false;
        const host = parsed.hostname.toLowerCase();
        if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
        // Reject raw IPv4/IPv6 literals (loopback, link-local, RFC1918, etc.)
        if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return false;
        return true;
    } catch {
        return false;
    }
}

async function resolvePublicHostOk(rawUrl) {
    if (!isSafePublicHttpUrl(rawUrl)) return false;
    try {
        const host = new URL(rawUrl).hostname;
        const records = await dns.lookup(host, { all: true, verbatim: true });
        return records.length > 0 && records.every((rec) => !isPrivateIp(rec.address));
    } catch {
        return false;
    }
}

async function fetchPublicWithSafeRedirects(startUrl, headers) {
    let current = startUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        if (!(await resolvePublicHostOk(current))) {
            return null;
        }
        const response = await fetch(current, {
            headers,
            redirect: "manual",
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (response.status >= 300 && response.status < 400) {
            const loc = response.headers.get("location");
            if (!loc) return null;
            try {
                current = new URL(loc, current).href;
            } catch {
                return null;
            }
            continue;
        }
        return response;
    }
    return null;
}

function isBoilerplateParagraph(text) {
    const normalized = text.replace(/\s+/g, " ").trim();
    if (normalized.length < 25) return true;
    return BOILERPLATE_PATTERNS.some((re) => re.test(normalized));
}

function splitDenseArticleBody(raw) {
    const cleaned = String(raw ?? "")
        .replace(/\r\n/g, "\n")
        .replace(/\u00a0/g, " ")
        .trim();
    if (!cleaned) return "";
    // If publisher already included paragraph breaks, preserve them.
    if (/\n{2,}/.test(cleaned) || cleaned.split("\n").filter((l) => l.trim().length > 25).length >= 3) {
        return cleaned;
    }
    // Single dense wall of text (common in JSON-LD articleBody): split into crisp 2-3 sentence paragraphs.
    const sentences = cleaned.match(/[^.!?]+[.!?]+(?:["”’)\]]+)?\s*/g);
    if (!sentences || sentences.length <= 3) return cleaned;
    const paragraphs = [];
    for (let i = 0; i < sentences.length; i += 3) {
        paragraphs.push(sentences.slice(i, i + 3).join("").trim());
    }
    return paragraphs.filter(Boolean).join("\n\n");
}

function extractJsonLdArticle($) {
    let bestBody = "";
    let bestImage = null;

    $("script[type='application/ld+json']").each((_, el) => {
        const raw = $(el).html();
        if (!raw) return;
        try {
            const parsed = JSON.parse(raw);
            const queue = Array.isArray(parsed) ? [...parsed] : [parsed];
            while (queue.length) {
                const node = queue.shift();
                if (!node || typeof node !== "object") continue;
                if (Array.isArray(node["@graph"])) queue.push(...node["@graph"]);
                const typeVal = Array.isArray(node["@type"]) ? node["@type"].join(" ") : String(node["@type"] ?? "");
                if (/Article|NewsArticle|ReportageNewsArticle|BlogPosting/i.test(typeVal)) {
                    if (typeof node.articleBody === "string" && node.articleBody.trim().length > bestBody.length) {
                        bestBody = cheerio.load(`<div>${node.articleBody}</div>`)("div").text().trim();
                    }
                    if (!bestImage && node.image) {
                        const imgCandidate = typeof node.image === "string"
                            ? node.image
                            : Array.isArray(node.image)
                                ? (typeof node.image[0] === "string" ? node.image[0] : node.image[0]?.url)
                                : node.image?.url;
                        if (typeof imgCandidate === "string" && /^https?:\/\//i.test(imgCandidate)) {
                            bestImage = imgCandidate;
                        }
                    }
                }
            }
        } catch {
            /* Ignore malformed JSON-LD blocks */
        }
    });

    return {
        body: bestBody ? splitDenseArticleBody(bestBody) : "",
        imageUrl: bestImage,
    };
}

function collectParagraphs($, container, normalizedHeadline) {
    const paragraphs = [];
    const seen = new Set();
    container.find("p, blockquote").each((_, el) => {
        const text = $(el).text().replace(/\s+/g, " ").trim();
        if (isBoilerplateParagraph(text)) return;
        const norm = normalizeNewsHeadline(text);
        if (!norm || norm === normalizedHeadline || seen.has(norm)) return;
        seen.add(norm);
        paragraphs.push(text);
    });
    return paragraphs;
}

function htmlFragmentToProse(rawHtml, headline = "") {
    if (!rawHtml) return "";
    const $ = cheerio.load(`<div>${rawHtml}</div>`);
    const root = $("div").first();
    const parts = root
        .find("p, li, blockquote")
        .map((_, el) => $(el).text().replace(/\s+/g, " ").trim())
        .get()
        .filter((p) => !isBoilerplateParagraph(p));
    const joined = parts.length ? parts.join("\n\n") : root.text().replace(/\s+/g, " ").trim();
    return cleanArticleContent(headline, splitDenseArticleBody(joined)) ?? "";
}

export function extractArticleFromHtml(html, headline = "") {
    if (!html || typeof html !== "string") return { content: null, imageUrl: null };
    const $ = cheerio.load(html);
    const normalizedHeadline = normalizeNewsHeadline(headline);

    const ogImage =
        $("meta[property='og:image']").attr("content")?.trim() ||
        $("meta[name='twitter:image']").attr("content")?.trim() ||
        null;

    // 1. JSON-LD extraction before mutating DOM
    const jsonLd = extractJsonLdArticle($);

    // 2. Remove non-article DOM noise
    $(NOISE_SELECTORS).remove();

    // 3. Semantic / publisher-specific container extraction
    let domParagraphs = [];
    let domLength = 0;
    for (const selector of CONTENT_SELECTORS) {
        const el = $(selector).first();
        if (!el.length) continue;
        const paragraphs = collectParagraphs($, el, normalizedHeadline);
        const totalLen = paragraphs.reduce((sum, p) => sum + p.length, 0);
        if (totalLen > domLength) {
            domLength = totalLen;
            domParagraphs = paragraphs;
        }
        // Good structured article match found
        if (totalLen >= 600 && paragraphs.length >= 3) break;
    }

    // 4. Paragraph-density fallback across parent blocks
    if (domLength < 400) {
        const scores = new Map();
        $("p").each((_, el) => {
            const text = $(el).text().replace(/\s+/g, " ").trim();
            if (isBoilerplateParagraph(text)) return;
            const parent = $(el).parent()[0];
            if (!parent) return;
            scores.set(parent, (scores.get(parent) ?? 0) + text.length);
        });
        let bestParent = null;
        let bestScore = 0;
        for (const [parent, score] of scores.entries()) {
            if (score > bestScore) {
                bestScore = score;
                bestParent = parent;
            }
        }
        if (bestParent && bestScore > domLength) {
            domParagraphs = collectParagraphs($, $(bestParent), normalizedHeadline);
            domLength = bestScore;
        }
    }

    const domBody = domParagraphs.join("\n\n");
    // Prefer structured DOM paragraphs when rich; otherwise prefer JSON-LD if substantially longer.
    const chosenRaw =
        domBody.length >= 450 && domBody.length >= jsonLd.body.length * 0.75
            ? domBody
            : jsonLd.body.length > domBody.length
                ? jsonLd.body
                : domBody;

    const cleaned = cleanArticleContent(headline, chosenRaw);
    const imageUrl =
        (ogImage && /^https?:\/\//i.test(ogImage) ? ogImage : null) ||
        jsonLd.imageUrl ||
        null;

    return { content: cleaned, imageUrl };
}

async function fetchWordPressRestFallback(articleUrl, headline) {
    try {
        const parsed = new URL(articleUrl);
        const segments = parsed.pathname.split("/").filter(Boolean);
        const slug = segments[segments.length - 1]?.replace(/\.html?$/i, "");
        const endpoints = [];
        if (slug && /^[a-z0-9][a-z0-9-]{2,120}$/i.test(slug)) {
            endpoints.push(`${parsed.origin}/wp-json/wp/v2/posts?slug=${encodeURIComponent(slug)}&_fields=content,jetpack_featured_media_url`);
        }
        const searchTerms = String(headline ?? "").trim().split(/\s+/).slice(0, 6).join(" ");
        if (searchTerms.length >= 8) {
            endpoints.push(`${parsed.origin}/wp-json/wp/v2/posts?search=${encodeURIComponent(searchTerms)}&per_page=1&_fields=content,jetpack_featured_media_url`);
        }
        for (const apiUrl of endpoints) {
            const response = await fetchPublicWithSafeRedirects(apiUrl, {
                ...BROWSER_FALLBACK_HEADERS,
                Accept: "application/json",
            });
            if (!response || !response.ok) continue;
            const ctype = response.headers.get("content-type") ?? "";
            if (!ctype.includes("json")) continue;
            const posts = JSON.parse((await response.text()).slice(0, 512_000));
            const post = Array.isArray(posts) ? posts[0] : null;
            const rendered = post?.content?.rendered;
            if (typeof rendered !== "string" || rendered.length < 120) continue;
            const content = htmlFragmentToProse(rendered, headline);
            if (!content || content.length < 300) continue;
            const imageUrl = typeof post?.jetpack_featured_media_url === "string" && /^https?:\/\//i.test(post.jetpack_featured_media_url)
                ? post.jetpack_featured_media_url
                : null;
            return { content, imageUrl };
        }
        return null;
    } catch {
        return null;
    }
}

function hasSufficientContent(content, excerpt) {
    const body = String(content ?? "").trim();
    if (!body) return false;
    const shortExcerpt = String(excerpt ?? "").trim();
    if (body.length < MIN_SUFFICIENT_CONTENT_CHARS) return false;
    if (shortExcerpt && normalizeNewsHeadline(body) === normalizeNewsHeadline(shortExcerpt)) return false;
    return true;
}

export function rememberRssFullBody(articleUrl, headline, rawHtmlOrText) {
    if (!articleUrl || !rawHtmlOrText) return;
    const cleaned = htmlFragmentToProse(rawHtmlOrText, headline);
    if (cleaned && cleaned.length >= 420) {
        const key = `news:rss-body:${canonicalNewsUrl(articleUrl)}`;
        void cache.set(key, cleaned, 24 * 60 * 60_000).catch(() => {});
    }
}

export async function resolveFullArticleContent(item, { forceRefresh = false } = {}) {
    if (!item) return item;
    if (!forceRefresh && hasSufficientContent(item.content, item.excerpt)) {
        return item;
    }

    // Fast path: check if RSS feed (<content:encoded>) already delivered the full story
    const rssBodyKey = item.articleUrl ? `news:rss-body:${canonicalNewsUrl(item.articleUrl)}` : null;
    if (rssBodyKey) {
        const cachedRssBody = await cache.get(rssBodyKey).catch(() => null);
        if (hasSufficientContent(cachedRssBody, item.excerpt)) {
            return { ...item, content: cachedRssBody };
        }
    }

    if (!item.articleUrl || !isSafePublicHttpUrl(item.articleUrl)) {
        return item;
    }

    const cacheKey = `news:full-article:v4:${item.id}`;
    const cooldownKey = `news:full-article-miss:v4:${item.id}`;
    if (!forceRefresh) {
        const cached = await cache.get(cacheKey).catch(() => null);
        if (cached?.content) {
            return {
                ...item,
                content: cached.content.length > (item.content?.length ?? 0) ? cached.content : item.content,
                imageUrl: item.imageUrl || cached.imageUrl || null,
            };
        }
        const recentlyMissed = await cache.get(cooldownKey).catch(() => null);
        if (recentlyMissed) {
            return item;
        }
    }

    let resolved = { content: null, imageUrl: null };
    try {
        let response = await fetchPublicWithSafeRedirects(item.articleUrl, FETCH_HEADERS);
        if (!response || response.status === 403 || response.status === 406 || response.status === 429) {
            response = await fetchPublicWithSafeRedirects(item.articleUrl, BROWSER_FALLBACK_HEADERS);
        }
        if (response && response.ok) {
            const contentType = response.headers.get("content-type") ?? "";
            if (/html|xml/i.test(contentType)) {
                const html = (await response.text()).slice(0, MAX_HTML_BYTES);
                resolved = extractArticleFromHtml(html, item.headline);
            }
        }
        if (!hasSufficientContent(resolved.content, item.excerpt)) {
            const wpFallback = await fetchWordPressRestFallback(item.articleUrl, item.headline);
            if (wpFallback?.content && wpFallback.content.length > (resolved.content?.length ?? 0)) {
                resolved = {
                    content: wpFallback.content,
                    imageUrl: resolved.imageUrl || wpFallback.imageUrl,
                };
            }
        }
    } catch (err) {
        logger.warn(
            { newsId: item.id, url: item.articleUrl, err: err instanceof Error ? err.message : String(err) },
            "On-demand article full-text fetch failed"
        );
    }

    if (hasSufficientContent(resolved.content, item.excerpt)) {
        void cache.set(cacheKey, resolved, FULL_ARTICLE_TTL_MS).catch(() => {});
    } else {
        // Never cache failed extractions for 12h — keep only a short 90s cooldown so retries work cleanly.
        void cache.set(cooldownKey, true, NEGATIVE_COOLDOWN_MS).catch(() => {});
    }

    const bestContent =
        resolved?.content && resolved.content.length > (item.content?.length ?? 0)
            ? resolved.content
            : item.content;

    return {
        ...item,
        content: bestContent,
        imageUrl: item.imageUrl || resolved?.imageUrl || null,
    };
}
