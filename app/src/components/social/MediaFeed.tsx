import { RollingNumber } from "@/components/shared/RollingNumber";
import { usePageState } from "@/hooks/usePageState";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import {
  Bookmark,
  CalendarDays,
  ChevronRight,
  Clock,
  Layers,
  Newspaper,
  Percent,
  Radio,
  Star,
  TrendingUp,
} from "lucide-react";
import { useMarketNews } from "@/hooks/useMarketNews";
import { NewsReaderSheet } from "@/components/news/NewsReaderSheet";
import { NewsStoryCard } from "@/components/news/NewsStoryCard";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { investmentThemes } from "@/data/investmentThemes";
import type { NewsItem } from "@/api/types";
import { dedupeNews } from "@/lib/news";
import { useLiveQuotes } from "@/hooks/useLiveQuotes";
import { useWatchlist } from "@/hooks/useWatchlist";
import { usePortfolio } from "@/hooks/usePortfolio";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { newsApi } from "@/api/newsApi";
import { toast } from "sonner";

interface MediaFeedProps {
  searchQuery: string;
}

type NewsTabId =
  | "all"
  | "wire"
  | "watchlist"
  | "markets"
  | "earnings"
  | "companies"
  | "economy"
  | "saved";

const SAVED_NEWS_KEY = "continua.savedNews.v1";

function readSavedNews(): NewsItem[] {
  try {
    const raw = localStorage.getItem(SAVED_NEWS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is NewsItem =>
        Boolean(x) &&
        typeof (x as NewsItem).id === "string" &&
        typeof (x as NewsItem).headline === "string",
    );
  } catch {
    return [];
  }
}

function writeSavedNews(items: NewsItem[]) {
  try {
    localStorage.setItem(SAVED_NEWS_KEY, JSON.stringify(items.slice(0, 60)));
  } catch {
    /* ignore storage quota */
  }
}

function formatWireClock(iso: string | null | undefined): string {
  if (!iso) return "--:--";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "--:--";
  return dt.toLocaleTimeString("en-KE", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatWireDateHeader(iso: string | null | undefined): string {
  if (!iso) return "Recent";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Recent";
  const today = new Date();
  if (dt.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (dt.toDateString() === yesterday.toDateString()) return "Yesterday";
  return dt.toLocaleDateString("en-KE", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

const NEWS_TABS: { id: NewsTabId; label: string }[] = [
  { id: "all", label: "Headlines" },
  { id: "wire", label: "24/7 Wire" },
  { id: "watchlist", label: "Watchlist" },
  { id: "earnings", label: "Earnings" },
  { id: "markets", label: "Markets" },
  { id: "companies", label: "Companies" },
  { id: "economy", label: "Economy" },
  { id: "saved", label: "Saved" },
];

type TopicFilterId = "earnings" | "dividends" | "economic" | "themes";

const TOPIC_FILTERS: { id: TopicFilterId; label: string; icon: typeof TrendingUp }[] = [
  { id: "earnings", label: "Earnings", icon: TrendingUp },
  { id: "dividends", label: "Dividends", icon: Percent },
  { id: "economic", label: "Economic", icon: CalendarDays },
  { id: "themes", label: "Themes", icon: Layers },
];

const EARNINGS_RE = /\b(earnings|profit|net profit|pre-tax|revenue|results|eps|half-year|full-year|quarterly|interim|annual results|loss|ebitda|income rose|income fell|turnover)\b/i;
const DIVIDENDS_RE = /\b(dividend|dividends|payout|ex-dividend|book closure|bonus share|interim dividend|final dividend|distribution|yield|shareholder payout)\b/i;
const ECONOMIC_RE = /\b(cbk|central bank|inflation|gdp|interest rate|monetary|shilling|treasury|t-bill|bond|budget|imf|world bank|fiscal|forex|exchange rate|tax|public debt|macro|economy|economic|kra|tariff|fuel price|cost of living)\b/i;
const THEME_KEYWORDS: Record<string, RegExp> = {
  "digital-banking": /\b(bank|banking|lender|credit|loan|digital bank|equity|kcb|co-op|absa|ncba|stanbic|dtb|im bank)\b/i,
  "mobile-money": /\b(m-pesa|mobile money|fintech|safaricom|airtel money|pesapal|payment|telco|telecom|5g|broadband|stablecoin)\b/i,
  "power-infrastructure": /\b(energy|power|kplc|kenya power|kengen|geothermal|electricity|solar|grid|infrastructure|cement|bamburi|east african portland|construction|transport|sgr|airport|port)\b/i,
  "dividend-income": /\b(dividend|payout|yield|eabl|bat|brewer|standard chartered|scbk|cash distribution)\b/i,
};
const ALL_THEMES_RE = new RegExp(
  Object.values(THEME_KEYWORDS).map((r) => r.source).join("|"),
  "i",
);

function matchesTopicFilter(item: NewsItem, topic: TopicFilterId, selectedThemeId: string): boolean {
  const hay = `${item.headline} ${item.excerpt ?? ""}`;
  if (topic === "earnings") {
    return item.category === "earnings" || item.impact?.topic === "Financial performance" || EARNINGS_RE.test(hay);
  }
  if (topic === "dividends") {
    return item.impact?.topic === "Shareholder income" || DIVIDENDS_RE.test(hay);
  }
  if (topic === "economic") {
    return item.category === "economy" || ECONOMIC_RE.test(hay);
  }
  // Themes: match by investmentTheme stocks or thematic keywords
  if (selectedThemeId !== "all") {
    const theme = investmentThemes.find((t) => t.slug === selectedThemeId);
    if (theme) {
      const symbolSet = new Set(theme.stocks.map((s) => s.toUpperCase()));
      if (item.symbols.some((s) => symbolSet.has(s.toUpperCase()))) return true;
      const re = THEME_KEYWORDS[theme.slug];
      if (re && re.test(hay)) return true;
    }
    return false;
  }
  const allThemeSymbols = new Set(investmentThemes.flatMap((t) => t.stocks.map((s) => s.toUpperCase())));
  return item.symbols.some((s) => allThemeSymbols.has(s.toUpperCase())) || ALL_THEMES_RE.test(hay);
}

/**
 * Real scraped Kenyan financial news — flat hairline layout inspired by
 * institutional mobile news desks: Headlines, 24/7 chronological wire,
 * Watchlist-matched news, category & topic filters (Earnings, Dividends,
 * Economic, Themes), and saved bookmarks.
 */
export function MediaFeed({ searchQuery }: MediaFeedProps) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const articleId = params.get("article");
  const [activeTab, setActiveTab] = usePageState<NewsTabId>(
    "media:category",
    "all",
  );
  const [activeTopic, setActiveTopic] = useState<TopicFilterId | null>(null);
  const [activeThemeId, setActiveThemeId] = useState<string>("all");
  const [readerItem, setReaderItem] = useState<NewsItem | null>(null);
  const [savedItems, setSavedItems] = useState<NewsItem[]>(() => readSavedNews());

  const apiCategory: NewsItem["category"] | undefined =
    !activeTopic &&
    (activeTab === "markets" ||
      activeTab === "earnings" ||
      activeTab === "companies" ||
      activeTab === "economy")
      ? activeTab
      : undefined;

  const { news, isLoading, isError, refetch, checkedAt, isFetching } =
    useMarketNews(apiCategory);

  const { watchlist } = useWatchlist();
  const { portfolio } = usePortfolio();

  const trackedSymbols = useMemo(() => {
    const set = new Set<string>();
    for (const w of watchlist) set.add(w.symbol.toUpperCase());
    for (const p of portfolio) set.add(p.symbol.toUpperCase());
    return set;
  }, [watchlist, portfolio]);

  const savedIds = useMemo(
    () => new Set(savedItems.map((item) => item.id)),
    [savedItems],
  );

  const toggleSave = useCallback((item: NewsItem) => {
    setSavedItems((prev) => {
      const exists = prev.some((x) => x.id === item.id);
      const next = exists
        ? prev.filter((x) => x.id !== item.id)
        : [item, ...prev];
      writeSavedNews(next);
      toast.success(exists ? "Removed from Saved News" : "Saved story");
      return next;
    });
  }, []);

  const openedViaPushRef = useRef(false);

  const article = useQuery({
    queryKey: ["continua", "news", "detail", articleId],
    queryFn: () => newsApi.getById(articleId!),
    enabled: !!articleId,
    staleTime: 30 * 60_000,
    retry: 1,
  });

  useEffect(() => {
    if (!articleId) {
      openedViaPushRef.current = false;
      setReaderItem(null);
    }
  }, [articleId]);

  const openArticle = useCallback(
    (item: NewsItem) => {
      setReaderItem(item);
      openedViaPushRef.current = true;
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set("article", item.id);
          return next;
        },
        { replace: false },
      );
    },
    [setParams],
  );

  const selectedArticle = articleId
    ? (article.data ??
      (readerItem?.id === articleId ? readerItem : null) ??
      news.find((item) => item.id === articleId) ??
      savedItems.find((item) => item.id === articleId) ??
      null)
    : readerItem;

  const closeArticle = () => {
    setReaderItem(null);
    if (articleId) {
      if (openedViaPushRef.current) {
        openedViaPushRef.current = false;
        navigate(-1);
        return;
      }
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("article");
          return next;
        },
        { replace: true },
      );
    }
  };

  const filtered = useMemo(() => {
    let base = activeTab === "saved" ? savedItems : dedupeNews(news);
    if (activeTopic) {
      base = base.filter((n) => matchesTopicFilter(n, activeTopic, activeThemeId));
    } else if (activeTab === "watchlist") {
      base = base.filter((n) =>
        n.symbols.some((s) => trackedSymbols.has(s.toUpperCase())),
      );
    }
    if (!searchQuery.trim()) return base;
    const q = searchQuery.toLowerCase();
    return base.filter(
      (n) =>
        n.headline.toLowerCase().includes(q) ||
        n.excerpt?.toLowerCase().includes(q) ||
        n.sourceName.toLowerCase().includes(q) ||
        n.symbols.some((s) => s.toLowerCase().includes(q)),
    );
  }, [activeTab, activeTopic, activeThemeId, savedItems, news, trackedSymbols, searchQuery]);

  const wireGroups = useMemo(() => {
    if (activeTab !== "wire") return [];
    const groups: { label: string; items: NewsItem[] }[] = [];
    for (const item of filtered) {
      const label = formatWireDateHeader(item.publishedAt);
      const last = groups[groups.length - 1];
      if (!last || last.label !== label) {
        groups.push({ label, items: [item] });
      } else {
        last.items.push(item);
      }
    }
    return groups;
  }, [activeTab, filtered]);

  const symbols = useMemo(
    () => [...new Set(filtered.flatMap((item) => item.symbols))],
    [filtered],
  );
  const { quotes } = useLiveQuotes(symbols);

  const newestPublishedAt = news.reduce(
    (latest, item) => Math.max(latest, Date.parse(item.publishedAt ?? "") || 0),
    0,
  );
  const olderFeed =
    newestPublishedAt > 0 &&
    checkedAt > 0 &&
    checkedAt - newestPublishedAt > 6 * 60 * 60_000;

  return (
    <div className="px-4 pt-2.5 pb-6 space-y-3">
      {articleId && article.isLoading && !selectedArticle && (
        <p role="status" className="text-xs text-muted-foreground">
          Opening story…
        </p>
      )}
      {articleId && article.isError && !selectedArticle && (
        <div role="alert" className="text-xs text-foreground space-x-2">
          <span>This story could not be opened.</span>
          <button
            type="button"
            className="text-primary underline"
            onClick={() => void article.refetch()}
          >
            Retry
          </button>
          <button type="button" className="underline" onClick={closeArticle}>
            Back
          </button>
        </div>
      )}

      {/* Sub-tab rail */}
      <ScrollArea className="w-full">
        <div className="flex items-center gap-1.5 pb-1">
          {NEWS_TABS.map((tab) => {
            const active = !activeTopic && activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-small-target
                onClick={() => {
                  setActiveTopic(null);
                  setActiveTab(tab.id);
                }}
                className={`inline-flex shrink-0 items-center gap-1 h-7 px-3 rounded-full text-[0.72rem] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/50 text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.id === "wire" && <Radio className="h-3 w-3" />}
                {tab.id === "watchlist" && <Star className="h-3 w-3" />}
                {tab.id === "saved" && <Bookmark className="h-3 w-3" />}
                <span>{tab.label}</span>
                {tab.id === "saved" && savedItems.length > 0 && (
                  <span className="ml-0.5 text-[0.625rem] opacity-85 tabular-nums">
                    {savedItems.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>

      {/* News Topic Filter Strip (Earnings, Dividends, Economic, Themes) */}
      <div className="space-y-2 border-y border-border/60 py-2">
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="News topic filters">
          {TOPIC_FILTERS.map((entry) => {
            const Icon = entry.icon;
            const isSelected = activeTopic === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                data-small-target
                aria-pressed={isSelected}
                onClick={() => {
                  setActiveTopic((prev) => (prev === entry.id ? null : entry.id));
                  if (entry.id !== "themes") setActiveThemeId("all");
                }}
                className={`flex items-center justify-center gap-1 rounded-full py-1.5 px-2 text-[0.6875rem] font-semibold transition-colors ${
                  isSelected
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground/85 hover:bg-primary/10 hover:text-primary"
                }`}
              >
                <Icon className={`h-3.5 w-3.5 shrink-0 ${isSelected ? "text-primary-foreground" : "text-primary"}`} />
                <span className="truncate">{entry.label}</span>
              </button>
            );
          })}
        </div>

        {activeTopic === "themes" && (
          <ScrollArea className="w-full">
            <div className="flex items-center gap-1.5 pt-0.5 pb-1">
              <button
                type="button"
                data-small-target
                onClick={() => setActiveThemeId("all")}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[0.6875rem] font-medium transition-colors ${
                  activeThemeId === "all"
                    ? "bg-primary/20 text-primary"
                    : "bg-muted/60 text-muted-foreground hover:text-foreground"
                }`}
              >
                All Themes
              </button>
              {investmentThemes.map((theme) => (
                <button
                  key={theme.slug}
                  type="button"
                  data-small-target
                  onClick={() => setActiveThemeId(theme.slug)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[0.6875rem] font-medium whitespace-nowrap transition-colors ${
                    activeThemeId === theme.slug
                      ? "bg-primary/20 text-primary"
                      : "bg-muted/60 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {theme.title}
                </button>
              ))}
            </div>
            <ScrollBar orientation="horizontal" />
          </ScrollArea>
        )}
      </div>

      {/* Freshness status line */}
      <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-muted-foreground">
        <span role="status" className="inline-flex items-center gap-1">
          <Clock className="h-3 w-3 text-primary/70" />
          {activeTopic
            ? `${TOPIC_FILTERS.find((t) => t.id === activeTopic)?.label} news · ${filtered.length} ${filtered.length === 1 ? "story" : "stories"}`
            : activeTab === "saved"
            ? `${savedItems.length} bookmarked ${savedItems.length === 1 ? "story" : "stories"} on this device`
            : activeTab === "watchlist"
              ? `Matching ${trackedSymbols.size} tracked NSE ${trackedSymbols.size === 1 ? "symbol" : "symbols"}`
              : isFetching
                ? "Checking headlines…"
                : isError
                  ? "Showing cached headlines"
                  : checkedAt
                    ? `Updated ${new Date(checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                    : "Waiting for headlines"}
        </span>
        {activeTopic && (
          <button
            type="button"
            data-small-target
            onClick={() => {
              setActiveTopic(null);
              setActiveThemeId("all");
            }}
            className="font-semibold text-primary hover:underline"
          >
            Show all
          </button>
        )}
        {activeTab === "watchlist" && trackedSymbols.size > 0 && (
          <button
            type="button"
            onClick={() => navigate("/watchlist")}
            className="inline-flex items-center gap-0.5 font-semibold text-primary"
          >
            Edit list
            <ChevronRight className="h-3 w-3" />
          </button>
        )}
      </div>

      {olderFeed && !isError && activeTab !== "saved" && (
        <p role="status" className="text-[0.72rem] text-muted-foreground">
          Latest publisher timestamp:{" "}
          <RollingNumber value={new Date(newestPublishedAt).toLocaleString()} />
          . Original publication dates are preserved.
        </p>
      )}

      {isError && activeTab !== "saved" && (
        <div role="status" className="text-xs text-muted-foreground">
          News could not refresh.{" "}
          {news.length ? "Showing cached stories." : "Check your connection."}{" "}
          <button
            type="button"
            className="font-semibold text-primary underline"
            onClick={() => void refetch()}
          >
            Retry
          </button>
        </div>
      )}

      {/* Body */}
      {isLoading && activeTab !== "saved" ? (
        <SkeletonRegion label="Loading headlines" className="divide-y divide-border/50">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-start gap-3 py-3.5">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-3 w-10" />
                </div>
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-3 w-11/12" />
              </div>
              <Skeleton className="h-20 w-24 shrink-0 rounded-xl" />
            </div>
          ))}
        </SkeletonRegion>
      ) : filtered.length === 0 ? (
        <div className="px-6 py-14 text-center">
          {activeTab === "saved" ? (
            <Bookmark className="h-9 w-9 mx-auto mb-2.5 text-muted-foreground/30" />
          ) : activeTab === "watchlist" ? (
            <Star className="h-9 w-9 mx-auto mb-2.5 text-muted-foreground/30" />
          ) : (
            <Newspaper className="h-9 w-9 mx-auto mb-2.5 text-muted-foreground/30" />
          )}
          <p className="text-sm font-bold">
            {activeTab === "saved"
              ? "No saved stories yet"
              : activeTab === "watchlist"
                ? trackedSymbols.size === 0
                  ? "Add stocks to your Watchlist or Portfolio"
                  : "No recent stories matched your tracked symbols"
                : isError
                  ? "News temporarily unavailable"
                  : "No stories yet"}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {activeTab === "saved"
              ? "Tap the bookmark icon on any headline to save it for quick reading."
              : activeTab === "watchlist"
                ? "Stories mentioning your watched or held NSE tickers appear here automatically."
                : searchQuery
                  ? "Try a different company, topic, ticker, or tab."
                  : "No verified financial stories in this feed yet."}
          </p>
        </div>
      ) : activeTab === "wire" && !activeTopic ? (
        /* 24/7 Chronological Flash Wire */
        <div className="space-y-4">
          {wireGroups.map((group) => (
            <section key={group.label}>
              <div className="sticky top-0 z-10 bg-background/95 py-1 text-[0.6875rem] font-bold uppercase tracking-wider text-primary backdrop-blur-sm">
                {group.label}
              </div>
              <ol className="relative ml-2 border-l border-border/70 pl-4">
                {group.items.map((item) => {
                  const isSaved = savedIds.has(item.id);
                  return (
                    <li
                      key={item.id}
                      className="relative border-b border-border/40 py-3 last:border-b-0"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute -left-[1.3125rem] top-4 h-2 w-2 rounded-full bg-primary ring-4 ring-background"
                      />
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2 text-[0.6875rem]">
                          <span className="rounded bg-primary/12 px-1.5 py-0.5 font-mono font-semibold tabular-nums text-primary">
                            {formatWireClock(item.publishedAt)}
                          </span>
                          <span className="truncate font-medium text-muted-foreground">
                            {item.sourceName}
                          </span>
                        </div>
                        <button
                          type="button"
                          data-small-target
                          aria-label={isSaved ? "Remove saved story" : "Save story"}
                          onClick={() => toggleSave(item)}
                          className={`inline-flex h-6 w-6 items-center justify-center rounded ${
                            isSaved
                              ? "text-primary"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <Bookmark
                            className={`h-3.5 w-3.5 ${isSaved ? "fill-primary" : ""}`}
                          />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => openArticle(item)}
                        className="block w-full text-left"
                      >
                        <h3 className="text-[0.835rem] font-bold leading-snug text-foreground">
                          {item.headline}
                        </h3>
                        {item.excerpt && (
                          <p className="mt-1 line-clamp-2 text-[0.72rem] leading-relaxed text-muted-foreground">
                            {item.excerpt}
                          </p>
                        )}
                      </button>
                      {item.symbols.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {item.symbols.slice(0, 4).map((sym) => {
                            const q = quotes[sym.toUpperCase()];
                            return (
                              <button
                                key={sym}
                                type="button"
                                data-small-target
                                onClick={() => navigate(`/stock/${sym}`)}
                                className="inline-flex items-center gap-1 rounded bg-muted/50 px-1.5 py-0.5 text-[0.625rem] font-semibold"
                              >
                                <span>${sym}</span>
                                {q && (
                                  <span
                                    className={`tabular-nums ${
                                      q.changePercent >= 0
                                        ? "text-bull"
                                        : "text-bear"
                                    }`}
                                  >
                                    {q.changePercent >= 0 ? "+" : ""}
                                    {q.changePercent.toFixed(2)}%
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      ) : (
        /* Standard flat hairline story feed */
        <div>
          {filtered.map((item) => (
            <NewsStoryCard
              key={item.id}
              item={item}
              quotes={quotes}
              saved={savedIds.has(item.id)}
              onToggleSave={toggleSave}
              onSymbolOpen={(symbol) => navigate(`/stock/${symbol}`)}
              onOpen={() => openArticle(item)}
            />
          ))}
        </div>
      )}

      <NewsReaderSheet
        item={selectedArticle}
        open={selectedArticle !== null}
        onOpenChange={(open) => !open && closeArticle()}
      />
    </div>
  );
}
