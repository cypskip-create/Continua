import { safeHttpUrl } from "@/lib/safeUrl";
import { useState } from "react";
import { Calendar, Newspaper, ExternalLink, ChevronRight } from "lucide-react";
import { formatTimestamp } from "@/lib/formatTimestamp";
import { useQuery } from "@tanstack/react-query";
import { announcementsApi } from "@/api/announcementsApi";
import { useSecurityNews } from "@/hooks/useSecurityNews";
import { InfoTip } from "@/components/portfolio/InfoTip";
import { Link } from "react-router-dom";
import { mediaStoryUrl } from "@/lib/mediaRoute";

interface Props {
  symbol: string;
  name: string;
  sector: string;
  price: number;
  changePercent: string;
  pe: string;
  eps: string;
  dividend: string;
}

type StockNewsSubTab = "all" | "headlines" | "filings";

export function NewsEventsTab({ symbol }: Props) {
  const [subTab, setSubTab] = useState<StockNewsSubTab>("all");

  const filingsQuery = useQuery({
    queryKey: ["continua", "announcements", symbol, "news-tab"],
    queryFn: () => announcementsApi.getForSymbol(symbol, { limit: 12 }),
    enabled: !!symbol,
    staleTime: 15 * 60_000,
  });
  const filings = filingsQuery.data ?? [];
  const { news, isLoading: newsLoading } = useSecurityNews(symbol);

  const showHeadlines = subTab === "all" || subTab === "headlines";
  const showFilings = subTab === "all" || subTab === "filings";

  return (
    <div className="space-y-4">
      {/* Moomoo tinted rectangular sub-tab pills */}
      <div className="flex items-center gap-1.5 border-b border-border/60 pb-2.5 overflow-x-auto scrollbar-hide">
        {(
          [
            { id: "all", label: "All", count: news.length + filings.length },
            { id: "headlines", label: "News", count: news.length },
            { id: "filings", label: "Filings", count: filings.length },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            data-small-target
            onClick={() => setSubTab(tab.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              subTab === tab.id
                ? "border-primary/45 bg-primary/14 text-primary"
                : "border-border/60 bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>{tab.label}</span>
            <span className="text-[0.625rem] opacity-75 tabular-nums">
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {showHeadlines && (
        <section>
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-1.5">
              <Newspaper className="h-3.5 w-3.5 text-primary" />
              <h4 className="text-xs font-bold">Latest News</h4>
              <InfoTip>
                Real headlines scraped from Kenyan business news feeds and
                matched to {symbol} by ticker or company name.
              </InfoTip>
            </div>
            <Link
              to="/traders-hub?tab=media"
              className="text-[0.6875rem] font-semibold text-primary"
            >
              All News
            </Link>
          </div>

          {newsLoading ? (
            <p className="py-5 text-center text-xs text-muted-foreground border-t border-border/50">
              Loading news…
            </p>
          ) : news.length === 0 ? (
            <p className="py-5 text-center text-xs text-muted-foreground border-t border-border/50">
              No recent headlines matched to {symbol} yet.
            </p>
          ) : (
            <div className="divide-y divide-border/50 border-t border-border/50">
              {news.map((n, index) => (
                <Link
                  key={n.id}
                  to={mediaStoryUrl(n.id)}
                  className="flex items-start gap-3 py-3 transition-colors active:bg-muted/25"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-[0.84rem] font-semibold leading-snug line-clamp-2 text-foreground">
                      {index < 2 && (
                        <span className="mr-1.5 inline-block rounded bg-primary/15 px-1.5 py-0.5 align-middle text-[0.58rem] font-bold uppercase tracking-wide text-primary">
                          TOP
                        </span>
                      )}
                      {n.headline}
                    </p>
                    <div className="flex items-center gap-1.5 text-[0.65rem] text-muted-foreground">
                      <span className="font-medium text-muted-foreground">
                        {n.sourceName}
                      </span>
                      <span className="opacity-50">·</span>
                      <span className="tabular-nums">
                        {n.publishedAt
                          ? formatTimestamp(n.publishedAt)
                          : "Date unknown"}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-1" />
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      {showFilings && (
        <section>
          <div className="flex items-center gap-1.5 mb-1.5">
            <Calendar className="h-3.5 w-3.5 text-primary" />
            <h4 className="text-xs font-bold">NSE Announcements &amp; Filings</h4>
            <InfoTip>
              Verified NSE company announcements collected by Continua&apos;s
              scraper.
            </InfoTip>
          </div>

          {filingsQuery.isLoading ? (
            <p className="py-5 text-center text-xs text-muted-foreground border-t border-border/50">
              Loading filings…
            </p>
          ) : filings.length === 0 ? (
            <p className="py-5 text-center text-xs text-muted-foreground border-t border-border/50">
              No NSE filings recorded for {symbol} yet.
            </p>
          ) : (
            <div className="divide-y divide-border/50 border-t border-border/50">
              {filings.map((f) => (
                <a
                  key={f.id}
                  href={safeHttpUrl(f.documentUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start gap-3 py-3 transition-colors active:bg-muted/25"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-[0.84rem] font-medium leading-snug line-clamp-2 text-foreground">
                      {f.title}
                    </p>
                    <p className="text-[0.65rem] tabular-nums text-muted-foreground">
                      NSE Filing ·{" "}
                      {f.publishedAt
                        ? formatTimestamp(f.publishedAt)
                        : "Date unknown"}
                    </p>
                  </div>
                  <ExternalLink className="h-3.5 w-3.5 text-primary/70 shrink-0 mt-1" />
                </a>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
