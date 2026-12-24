/**
 * Lightweight, polite direct RSS/Atom collector for approved Kenyan financial news feeds.
 * Ensures market.news_items stays continuously fresh even when the separate Render scraper
 * service is asleep or in render-light mode, without requiring Chromium or extra Neon polls.
 */
import * as cheerio from "../../utils/htmlDom.js";
import { logger } from "../../monitoring/logger.js";
import { newsRepository } from "../../storage/repositories/newsRepository.js";
import { resolveStockMentions } from "../entityResolution/resolveStockMentions.js";
import { classifyNewsCategory } from "../entityResolution/classifyNewsCategory.js";
import { isFinancialNews } from "../../domain/newsQuality.js";
import { rememberRssFullBody } from "../../services/news/articleContentFetcher.js";

const USER_AGENT = "ContinuaBot/1.0 (+https://github.com/cypskip-create/Continua)";
const MAX_FEED_BYTES = 512 * 1024;
const MIN_COLLECTION_INTERVAL_MS = 15 * 60_000;

export const KENYAN_FINANCIAL_RSS_FEEDS = [
    { id: "business-daily", name: "Business Daily Africa", url: "https://www.businessdailyafrica.com/service/rss/bd/1939132/feed.rss" },
    { id: "capital-business", name: "Capital Business Kenya", url: "https://capitalfm.africa/business/feed/" },
    { id: "soko-directory", name: "Soko Directory", url: "https://sokodirectory.com/feed/" },
    { id: "standard-business", name: "The Standard Business", url: "https://www.standardmedia.co.ke/rss/business.php" },
    { id: "nairobi-leo-business", name: "Nairobi Leo Business", url: "https://nairobileo.co.ke/feed/business" },
    { id: "techtrendske", name: "TechTrendsKE", url: "https://techtrendske.co.ke/feed/" },
    { id: "cma-kenya", name: "Capital Markets Authority Kenya", url: "https://www.cma.or.ke/feed/" },
    { id: "kenyan-wallstreet", name: "The Kenyan Wallstreet", url: "https://kenyanwallstreet.com/feed/" },
    { id: "eastafrican-business", name: "The EastAfrican Business", url: "https://www.theeastafrican.co.ke/service/rss/tea/1297954/feed.rss" },
    { id: "bizna-kenya", name: "Bizna Kenya", url: "https://biznakenya.com/feed/" },
    { id: "the-star-business", name: "The Star Kenya Business", url: "https://www.the-star.co.ke/rss/business" },
    { id: "business-today-kenya", name: "Business Today Kenya", url: "https://businesstoday.co.ke/feed/" },
    { id: "khusoko", name: "Khusoko East Africa Markets", url: "https://khusoko.com/feed/" },
    { id: "kenya-insights-business", name: "Kenya Insights Business", url: "https://kenyainsights.com/category/business/feed/" },
    { id: "citizen-business", name: "Citizen Digital Business", url: "https://www.citizen.digital/rss/business" },
    { id: "kenyans-business", name: "Kenyans.co.ke Business", url: "https://www.kenyans.co.ke/feeds/business" },
    { id: "african-markets-kenya", name: "African Markets NSE", url: "https://www.african-markets.com/en/stock-markets/nse?format=feed&type=rss" },
];

const conditionalHeaders = new Map();
let lastDirectRunAt = 0;

function stripHtml(raw) {
    if (!raw) return "";
    return cheerio.load(`<div>${raw}</div>`)("div").text().replace(/\s+/g, " ").trim();
}

export function parseRssXml(xml, feed) {
    const $ = cheerio.load(xml, { xmlMode: true });
    const items = [];
    const nodes = $("item").length ? $("item") : $("entry");
    nodes.each((_, el) => {
        if (items.length >= 25) return false;
        const node = $(el);
        const headline = node.find("title").first().text().replace(/\s+/g, " ").trim();
        let link = node.find("link").first().text().trim();
        if (!link) link = node.find("link[href]").first().attr("href")?.trim() ?? "";
        if (!headline || !link || !/^https?:\/\//i.test(link)) return;
        const rawEncoded = node.find("content\\:encoded, content").first().text();
        const rawDesc = node.find("description, summary").first().text() || rawEncoded;
        const excerpt = stripHtml(rawDesc).slice(0, 400);
        const fullContentHtml = rawEncoded && rawEncoded.length > rawDesc.length ? rawEncoded : rawDesc;
        const rawDate = node.find("pubDate, published, updated, dc\\:date").first().text().trim();
        const parsedMs = rawDate ? Date.parse(rawDate) : NaN;
        const publishedAt = Number.isFinite(parsedMs) && parsedMs <= Date.now() + 86_400_000
            ? new Date(parsedMs).toISOString()
            : null;
        const imageUrl =
            node.find("media\\:content[url], media\\:thumbnail[url], enclosure[type^='image'][url]").first().attr("url")?.trim() ??
            null;
        items.push({
            headline,
            excerpt,
            fullContentHtml,
            articleUrl: link,
            source: feed.id,
            sourceName: feed.name,
            imageUrl: imageUrl && /^https?:\/\//i.test(imageUrl) ? imageUrl : null,
            publishedAt,
        });
    });
    return items;
}

async function fetchFeed(feed) {
    const cond = conditionalHeaders.get(feed.url) ?? {};
    const headers = {
        "User-Agent": USER_AGENT,
        Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9",
        ...(cond.etag ? { "If-None-Match": cond.etag } : {}),
        ...(cond.lastModified ? { "If-Modified-Since": cond.lastModified } : {}),
    };
    const res = await fetch(feed.url, { headers, signal: AbortSignal.timeout(12_000) });
    if (res.status === 304) return [];
    if (!res.ok) return [];
    const contentLength = Number(res.headers.get("content-length") ?? 0);
    if (contentLength > MAX_FEED_BYTES) return [];
    const text = (await res.text()).slice(0, MAX_FEED_BYTES);
    const etag = res.headers.get("etag");
    const lastModified = res.headers.get("last-modified");
    if (etag || lastModified) conditionalHeaders.set(feed.url, { etag, lastModified });
    return parseRssXml(text, feed);
}

export async function collectDirectRssNews(exchange = "NSE", { force = false } = {}) {
    if (!force && Date.now() - lastDirectRunAt < MIN_COLLECTION_INTERVAL_MS) {
        return { skipped: true, inserted: 0, feedsChecked: 0 };
    }
    lastDirectRunAt = Date.now();
    let inserted = 0;
    let feedsChecked = 0;
    for (const feed of KENYAN_FINANCIAL_RSS_FEEDS) {
        try {
            feedsChecked++;
            const entries = await fetchFeed(feed);
            for (const entry of entries) {
                const securityIds = await resolveStockMentions(entry.headline, entry.excerpt, exchange);
                if (!isFinancialNews(entry.headline, entry.excerpt, securityIds.length > 0)) continue;
                const category = classifyNewsCategory(`${entry.headline}\n${entry.excerpt}`);
                await newsRepository.upsert({
                    headline: entry.headline,
                    excerpt: entry.excerpt || entry.headline,
                    articleUrl: entry.articleUrl,
                    source: entry.source,
                    sourceName: entry.sourceName,
                    category,
                    securityIds,
                    imageUrl: entry.imageUrl,
                    scrapedArtifactId: null,
                    scrapedExtractionId: null,
                    extractionConfidence: 0.75,
                    needsReview: securityIds.length === 0,
                    publishedAt: entry.publishedAt,
                });
                rememberRssFullBody(entry.articleUrl, entry.headline, entry.fullContentHtml);
                inserted++;
            }
        }
        catch (err) {
            logger.warn({ feed: feed.id, err: err instanceof Error ? err.message : String(err) }, "Direct RSS feed fetch skipped");
        }
    }
    if (inserted > 0) {
        logger.info({ feedsChecked, inserted }, "Direct Kenyan financial RSS news refresh complete");
    }
    return { skipped: false, inserted, feedsChecked };
}
