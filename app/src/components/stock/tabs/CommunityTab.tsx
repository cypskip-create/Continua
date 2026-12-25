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
    <div className="space-y-4">
      {/* Moomoo Top Bullish vs Bearish Sentiment Poll Card */}
      <div className="rounded-xl border border-border/60 bg-card p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-foreground">What&apos;s your take on ${symbol}?</h4>
            <p className="text-[0.65rem] text-muted-foreground mt-0.5">
              Based on <RollingNumber value={relevant.length} /> TradersHub posts
              {sentiment.unclassified > 0 ? ` · ${sentiment.unclassified} neutral` : ""}
            </p>
          </div>
          <span className="rounded-md bg-muted px-2 py-0.5 text-[0.625rem] font-semibold text-muted-foreground tabular-nums">
            <RollingNumber value={relevant.length} /> posts
          </span>
        </div>

        {/* Split Sentiment Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold tabular-nums">
            <span className="text-bull flex items-center gap-1">
              <TrendingUp className="h-3.5 w-3.5" />
              Bullish <RollingNumber value={sentiment.bullPct} />%
            </span>
            <span className="text-bear flex items-center gap-1">
              <RollingNumber value={sentiment.bearPct} />% Bearish
              <TrendingDown className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-bull" style={{ width: `${sentiment.bullPct}%` }} />
            <div className="h-full bg-bear" style={{ width: `${sentiment.bearPct}%` }} />
          </div>
        </div>

        {/* Moomoo Side-by-Side Bullish / Bearish CTA Buttons */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => navigate(`/traders-hub?compose=true&ticker=${encodeURIComponent(symbol)}&stance=bullish`)}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-bull/35 bg-bull/12 py-2 text-xs font-bold text-bull hover:bg-bull/18 transition-colors"
          >
            <TrendingUp className="h-3.5 w-3.5" />
            Bullish
          </button>
          <button
            type="button"
            onClick={() => navigate(`/traders-hub?compose=true&ticker=${encodeURIComponent(symbol)}&stance=bearish`)}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-bear/35 bg-bear/12 py-2 text-xs font-bold text-bear hover:bg-bear/18 transition-colors"
          >
            <TrendingDown className="h-3.5 w-3.5" />
            Bearish
          </button>
        </div>
      </div>

      {/* Filter Pills & Flat Stock Comments Feed */}
      <div className="space-y-3">
        {relevant.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" role="tablist" aria-label="Comment filters">
            {([
              ["all", `All (${relevant.length})`],
              ["popular", "Popular"],
              ["bullish", `Bullish (${sentiment.bull})`],
              ["bearish", `Bearish (${sentiment.bear})`],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filter === id}
                onClick={() => setFilter(id)}
                className={`shrink-0 rounded-lg border px-3 py-1.5 text-[0.7rem] font-semibold transition-colors ${
                  filter === id
                    ? "border-primary/45 bg-primary/14 text-primary"
                    : "border-border/60 bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {visiblePosts.length === 0 ? (
          <div className="rounded-xl border border-border/50 bg-card/50 py-8 px-4 text-center space-y-2.5">
            <MessageSquare className="h-7 w-7 text-primary mx-auto opacity-80" />
            <p className="text-sm font-semibold">
              {relevant.length === 0 ? `Start the $${symbol} conversation` : `No ${filter} comments yet`}
            </p>
            <p className="text-xs text-muted-foreground">
              {relevant.length === 0
                ? `Share your thesis, earnings notes, or chart setup for $${symbol}.`
                : `Switch filter or add your own ${filter} take on $${symbol}.`}
            </p>
            <Button
              className="rounded-full"
              size="sm"
              onClick={() => navigate(`/traders-hub?compose=true&ticker=${encodeURIComponent(symbol)}`)}
            >
              <Feather className="h-3.5 w-3.5 mr-1.5" />
              Write a Post
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-border/50 border-t border-border/50">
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
                  className="py-3.5 cursor-pointer active:opacity-75 transition-opacity"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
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
                  <p className="text-[0.8125rem] leading-relaxed line-clamp-3 text-foreground/90">{p.content}</p>
                  <div className="flex items-center gap-5 mt-2.5 text-[0.6875rem] text-muted-foreground tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Heart className="h-3.5 w-3.5" /> <RollingNumber value={p.likes_count || 0} />
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3.5 w-3.5" /> <RollingNumber value={p.comments_count || 0} />
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Repeat2 className="h-3.5 w-3.5" /> <RollingNumber value={p.reposts_count || 0} />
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

      {/* Moomoo-style crisp flat circular compose FAB */}
      <button
        type="button"
        aria-label={`Post about $${symbol}`}
        onClick={() => navigate(`/traders-hub?compose=true&ticker=${encodeURIComponent(symbol)}`)}
        className="fixed bottom-28 right-4 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground border border-primary/40 hover:bg-primary/90 active:scale-95 transition-transform"
      >
        <Feather className="h-5 w-5" />
      </button>
    </div>
  );
}
