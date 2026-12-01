import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MessageSquare, TrendingUp, TrendingDown, Feather, Heart, Repeat2 } from "lucide-react";
import { RollingNumber } from "@/components/shared/RollingNumber";
import { Button } from "@/components/ui/button";
import { usePosts } from "@/hooks/usePosts";
import { classifyStockSentiment } from "@/lib/communitySentiment";
import { formatPostDate } from "@/lib/formatTimestamp";

interface Props {
  symbol: string;
}

type CommentFilter = "all" | "bullish" | "bearish" | "popular";

export function CommunityTab({ symbol }: Props) {
  const navigate = useNavigate();
  const { posts } = usePosts();
  const [filter, setFilter] = useState<CommentFilter>("all");

  const relevant = useMemo(() => {
    const sym = symbol.toUpperCase();
    return (posts || []).filter(
      (p) =>
        (p.stock_mentions || []).map((s: string) => s.toUpperCase()).includes(sym) ||
        p.content?.toUpperCase().includes(`$${sym}`),
    );
  }, [posts, symbol]);

  const classified = useMemo(
    () =>
      relevant.map((post) => ({
        post,
        stance: classifyStockSentiment(post.content || "", symbol),
      })),
    [relevant, symbol],
  );

  const sentiment = useMemo(() => {
    const bull = classified.filter((c) => c.stance === "bullish").length;
    const bear = classified.filter((c) => c.stance === "bearish").length;
    const total = bull + bear;
    return {
      bull,
      bear,
      bullPct: total ? Math.round((bull / total) * 100) : 0,
      bearPct: total ? 100 - Math.round((bull / total) * 100) : 0,
      unclassified: classified.length - total,
    };
  }, [classified]);

  const visiblePosts = useMemo(() => {
    let list = classified;
    if (filter === "bullish") list = list.filter((c) => c.stance === "bullish");
    else if (filter === "bearish") list = list.filter((c) => c.stance === "bearish");
    if (filter === "popular") {
      list = [...list].sort(
        (a, b) =>
          (b.post.likes_count || 0) +
          (b.post.comments_count || 0) * 2 -
          ((a.post.likes_count || 0) + (a.post.comments_count || 0) * 2),
      );
    }
    return list.slice(0, 8);
  }, [classified, filter]);

  return (
    <div className="divide-y divide-border/50">
      {/* Flat Sentiment Bar */}
      <div className="pb-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold">Community Sentiment · ${symbol}</h4>
          <span className="text-[0.625rem] text-muted-foreground tabular-nums">
            <RollingNumber value={relevant.length} /> posts
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <TrendingUp className="h-3.5 w-3.5 text-bull shrink-0" />
          <span className="font-bold text-bull tabular-nums">
            <RollingNumber value={sentiment.bullPct} />%
          </span>
          <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden flex">
            <div className="h-full bg-bull" style={{ width: `${sentiment.bullPct}%` }} />
            <div className="h-full bg-bear" style={{ width: `${sentiment.bearPct}%` }} />
          </div>
          <span className="font-bold text-bear tabular-nums">
            <RollingNumber value={sentiment.bearPct} />%
          </span>
          <TrendingDown className="h-3.5 w-3.5 text-bear shrink-0" />
        </div>
        <p className="text-[0.625rem] text-muted-foreground">
          Based on <RollingNumber value={relevant.length} /> recent TradersHub posts mentioning ${symbol}.{" "}
          <RollingNumber value={sentiment.unclassified} /> neutral or mixed.
        </p>

        {/* Quick Compose Prompt Bar */}
        <button
          type="button"
          onClick={() => navigate(`/traders-hub?compose=true&ticker=${encodeURIComponent(symbol)}`)}
          className="mt-1 flex w-full items-center justify-between rounded-full bg-muted/50 px-3.5 py-2 text-left text-xs text-muted-foreground hover:bg-muted/80 transition-colors"
        >
          <span>Share your view on ${symbol}…</span>
          <span className="inline-flex items-center gap-1 font-semibold text-primary">
            <Feather className="h-3 w-3" /> Post
          </span>
        </button>
      </div>

      {/* Filter Pills & Flat Stock Comments Feed */}
      <div className="pt-3 space-y-3">
        {relevant.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" role="tablist" aria-label="Comment filters">
            {([
              ["all", `All (${relevant.length})`],
              ["popular", "Most Liked"],
              ["bullish", `Bullish (${sentiment.bull})`],
              ["bearish", `Bearish (${sentiment.bear})`],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filter === id}
                onClick={() => setFilter(id)}
                className={`shrink-0 rounded-full px-3 py-1 text-[0.6875rem] font-semibold transition-colors ${
                  filter === id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/50 text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {visiblePosts.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <MessageSquare className="h-7 w-7 text-primary mx-auto opacity-80" />
            <p className="text-sm font-semibold">
              {relevant.length === 0 ? "Start the conversation" : `No ${filter} comments yet`}
            </p>
            <p className="text-xs text-muted-foreground">
              {relevant.length === 0
                ? `No posts yet mention $${symbol}. Share your thesis with NSE investors.`
                : `Switch filter or add your own ${filter} take on $${symbol}.`}
            </p>
            <Button
              className="rounded-full"
              size="sm"
              onClick={() => navigate(`/traders-hub?compose=true&ticker=${encodeURIComponent(symbol)}`)}
            >
              Post on TradersHub
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-border/40">
            {visiblePosts.map(({ post: p, stance }) => {
              const handle = (p.author as { handle?: string | null } | undefined)?.handle;
              return (
                <div
                  key={p.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/traders-hub/post/${p.id}`)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") navigate(`/traders-hub/post/${p.id}`);
                  }}
                  className="py-3 cursor-pointer active:opacity-75 transition-opacity"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-xs font-bold truncate">
                        {p.author?.full_name || "Investor"}
                        {handle && <span className="font-normal text-muted-foreground"> @{handle}</span>}
                      </p>
                      {stance !== "neutral" && (
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[0.5625rem] font-bold uppercase ${
                            stance === "bullish" ? "bg-bull/12 text-bull" : "bg-bear/12 text-bear"
                          }`}
                        >
                          {stance}
                        </span>
                      )}
                    </div>
                    <span className="text-[0.625rem] text-muted-foreground shrink-0">
                      {formatPostDate(p.created_at)}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed line-clamp-3 text-foreground/90">{p.content}</p>
                  <div className="flex items-center gap-4 mt-2 text-[0.6875rem] text-muted-foreground tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Heart className="h-3 w-3" /> <RollingNumber value={p.likes_count || 0} />
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3 w-3" /> <RollingNumber value={p.comments_count || 0} />
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Repeat2 className="h-3 w-3" /> <RollingNumber value={p.reposts_count || 0} />
                    </span>
                  </div>
                </div>
              );
            })}
            <div className="pt-3">
              <button
                type="button"
                onClick={() => navigate(`/traders-hub?search=$${encodeURIComponent(symbol)}`)}
                className="w-full py-2 text-center text-xs font-semibold text-primary hover:underline"
              >
                View all ${symbol} discussions on TradersHub →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
