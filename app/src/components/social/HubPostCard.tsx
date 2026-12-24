import { RollingNumber } from "@/components/shared/RollingNumber";
import { PostAttachments } from "./PostAttachments";
import { SafetyMenuItems } from './SafetyMenuItems';
import { postPreview } from '@/lib/postPreview';
import { memo } from "react";
import { useNavigate } from "react-router-dom";
import {
  MessageSquare,
  Bookmark,
  BookmarkCheck,
  Share2,
  MoreHorizontal,
  Trash2,
  Pencil,
  Link2,
  EyeOff,
  Verified,
  TrendingUp,
  TrendingDown,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Post } from "@/hooks/usePosts";
import {
  CommunityReactionButton,
  CommunityReaction,
  ReactionChips,
  BULLISH_REACTIONS,
  BEARISH_REACTIONS,
} from "./CommunityReactionButton";
import { atHandle, getHandle, getInitials } from "@/lib/handle";
import { formatPostDate } from "@/lib/formatTimestamp";
import { useToast } from "@/hooks/use-toast";

export interface PostQuoteSummary {
  lastPrice: number;
  changePercent: number;
}

export interface HubPostCardProps {
  post: Post;
  priority?: boolean;
  currentUserId?: string;
  isFollowing?: boolean;
  followPending?: boolean;
  quotes?: Record<string, PostQuoteSummary>;
  onFollow?: (userId: string) => void;
  onOpen: (post: Post) => void;
  onComment: (post: Post) => void;
  onReact: (postId: string, reaction: CommunityReaction) => void;
  onBookmark: (postId: string) => void;
  onShare: (post: Post) => void;
  onDelete?: (postId: string) => void;
  onEdit?: (post: Post) => void;
  onReport?: (postId: string) => void;
  onHide?: (postId: string) => void;
}

/** Split content into a headline + body excerpt, matching Moomoo Moo Community cards. */
export function splitContent(content: string) {
  const lines = content.split("\n").map(l => l.trim()).filter(Boolean);
  if (lines.length > 1 && lines[0].length <= 120) {
    return { title: lines[0], body: lines.slice(1).join("\n") };
  }
  if (content.length > 90) {
    const cut = content.slice(0, 88);
    const at = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
    if (at > 40) return { title: content.slice(0, at + 1), body: content.slice(at + 2) };
  }
  return { title: content, body: "" };
}

/** Derive an honest Bullish/Bearish stance badge from explicit tags/text or reactions. */
export function derivePostStance(post: Post): "bullish" | "bearish" | null {
  const text = (post.content || "").toLowerCase();
  const hasBullTag = /#bullish\b|\bbullish\b|\bbuy the dip\b|\bbreakout\b/.test(text);
  const hasBearTag = /#bearish\b|\bbearish\b|\bselloff\b|\bovervalued\b/.test(text);
  if (hasBullTag && !hasBearTag) return "bullish";
  if (hasBearTag && !hasBullTag) return "bearish";

  let bull = 0;
  let bear = 0;
  for (const [key, count] of Object.entries(post.reaction_counts || {})) {
    const n = count || 0;
    if (BULLISH_REACTIONS.has(key as CommunityReaction)) bull += n;
    if (BEARISH_REACTIONS.has(key as CommunityReaction)) bear += n;
  }
  if (bull >= 2 && bull >= bear * 2) return "bullish";
  if (bear >= 2 && bear >= bull * 2) return "bearish";
  return null;
}

export function renderRichText(text: string, navigate: (url: string) => void) {
  return text.split(/(\$[A-Z]{2,8}|#\w+|@\w+)/g).map((part, i) => {
    if (/^\$[A-Z]{2,8}$/.test(part)) {
      return (
        <span key={i} className="text-primary font-semibold hover:underline" onClick={e => { e.stopPropagation(); navigate(`/stock/${part.slice(1)}`); }}>
          {part}
        </span>
      );
    }
    if (part.startsWith("#")) {
      return (
        <span key={i} className="text-primary font-medium hover:underline" onClick={e => { e.stopPropagation(); navigate(`/traders-hub?search=${encodeURIComponent(part)}`); }}>
          {part}
        </span>
      );
    }
    if (part.startsWith("@")) {
      return <span key={i} className="text-primary font-medium">{part}</span>;
    }
    return <span key={i}>{part}</span>;
  });
}

export const HubPostCard = memo(function HubPostCard({
  priority = false,
  post, currentUserId, isFollowing, followPending = false, quotes, onFollow, onOpen, onComment,
  onReact, onBookmark, onShare, onDelete, onEdit, onHide,
}: HubPostCardProps) {
  const navigate = useNavigate();
  const { toast } = useToast();

  const author = post.author;
  const handle = getHandle(author ? { ...author } : { user_id: post.user_id });
  const isOwn = currentUserId === post.user_id;
  const preview = postPreview(post.content);
  const { title, body } = splitContent(preview.text);
  const stance = derivePostStance(post);
  const mentions = Array.from(new Set((post.stock_mentions || []).map(s => s.toUpperCase()))).slice(0, 4);
  const hashtag = post.content.match(/#[A-Za-z0-9_]{2,28}/)?.[0] || null;
  const canEdit = isOwn && !!onEdit && Date.now() - new Date(post.created_at).getTime() < 30 * 60 * 1000;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/traders-hub/post/${post.id}`);
      toast({ title: "Link copied" });
    } catch { /* clipboard unavailable */ }
  };

  return (
    <article className="cv-card-post px-4 pt-3.5 pb-3 border-b border-border/60 bg-background transition-colors">
      {/* Moomoo-style Identity Row */}
      <div className="flex items-start gap-2.5">
        <Avatar
          className="h-9 w-9 shrink-0 cursor-pointer"
          onClick={e => { e.stopPropagation(); navigate(`/profile/${post.user_id}`); }}
        >
          <AvatarImage src={author?.avatar_url || ""} className="object-cover" />
          <AvatarFallback className="bg-muted text-foreground text-[0.6875rem] font-bold">{getInitials(author?.full_name)}</AvatarFallback>
        </Avatar>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <button
              type="button"
              onClick={e => { e.stopPropagation(); navigate(`/profile/${post.user_id}`); }}
              className="font-bold text-[0.8125rem] truncate max-w-[55%] text-left hover:underline"
            >
              {author?.full_name || "Investor"}
            </button>
            <Verified className="h-3 w-3 text-primary fill-primary shrink-0" />
            <span className="text-[0.72rem] text-muted-foreground truncate">{atHandle({ handle })}</span>
            {stance && (
              <span
                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[0.625rem] font-bold uppercase tracking-wide ${
                  stance === "bullish"
                    ? "bg-bull/12 text-bull"
                    : "bg-bear/12 text-bear"
                }`}
              >
                {stance === "bullish" ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
                {stance === "bullish" ? "Bullish" : "Bearish"}
              </span>
            )}
          </div>
          <p className="text-[0.6875rem] text-muted-foreground mt-0.5">
            {formatPostDate(post.created_at)}
            {post.edited_at ? " · edited" : ""}
          </p>
        </div>

        {!isOwn && onFollow && isFollowing === undefined && (
          <span role="status" className="text-xs text-muted-foreground">Checking…</span>
        )}
        {!isOwn && onFollow && isFollowing === false && (
          <button
            type="button"
            data-small-target
            disabled={followPending}
            onClick={e => { e.stopPropagation(); onFollow(post.user_id); }}
            className="shrink-0 h-7 px-3 rounded-full border border-primary/40 bg-primary/10 text-[0.72rem] font-bold text-primary hover:bg-primary/15 transition-colors"
          >
            {followPending ? "Updating…" : "+ Follow"}
          </button>
        )}
      </div>

      {/* Post Body */}
      <div
        className="mt-2.5 cursor-pointer"
        role="link"
        tabIndex={0}
        aria-label="Read full post and comments"
        onClick={() => { if (!window.getSelection()?.toString()) onOpen(post); }}
        onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(post); } }}
      >
        <h3 className="text-[0.9375rem] font-bold leading-snug break-words">{renderRichText(title, navigate)}</h3>
        {body && (
          <p className="mt-1 text-[0.8125rem] leading-[1.55] text-muted-foreground whitespace-pre-wrap break-words">
            {renderRichText(body, navigate)}
          </p>
        )}
        {preview.truncated && <span className="mt-1 inline-block text-xs font-semibold text-primary">Read full post</span>}
      </div>

      {/* Moomoo Inline Live $TICKER Quote Chips */}
      {mentions.length > 0 && (
        <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
          {mentions.map(sym => {
            const q = quotes?.[sym];
            const hasPrice = q && Number.isFinite(q.lastPrice) && q.lastPrice > 0;
            const chg = q?.changePercent;
            const hasChg = typeof chg === "number" && Number.isFinite(chg);
            const isUp = (chg ?? 0) >= 0;
            return (
              <button
                key={sym}
                type="button"
                data-small-target
                onClick={e => { e.stopPropagation(); navigate(`/stock/${sym}`); }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-card px-2.5 py-1 text-[0.72rem] font-semibold tabular-nums hover:border-border transition-colors"
              >
                <span className="text-primary font-bold">${sym}</span>
                {hasPrice && (
                  <span className="text-foreground">{q.lastPrice.toFixed(2)}</span>
                )}
                {hasChg && (
                  <span className={isUp ? "text-bull" : "text-bear"}>
                    {isUp ? "+" : ""}{chg.toFixed(2)}%
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Media / Poll / Portfolio Attachments */}
      <PostAttachments post={post} priority={priority} />

      {/* Quoted Post */}
      {post.quoted_post && (
        <div
          className="mt-2.5 rounded-xl border border-border/70 bg-card p-2.5 cursor-pointer hover:border-border transition-colors"
          onClick={e => { e.stopPropagation(); navigate(`/traders-hub/post/${post.quoted_post!.id}`); }}
        >
          <div className="flex items-center gap-1.5 text-[0.6875rem]">
            <Avatar className="h-4 w-4">
              <AvatarImage src={post.quoted_post.author?.avatar_url || ""} />
              <AvatarFallback className="text-[0.5rem]">{getInitials(post.quoted_post.author?.full_name)}</AvatarFallback>
            </Avatar>
            <span className="font-bold truncate">{post.quoted_post.author?.full_name || "Investor"}</span>
            <span className="text-muted-foreground">{atHandle(post.quoted_post.author as any)}</span>
          </div>
          <p className="text-[0.75rem] mt-1 line-clamp-3 text-muted-foreground">{post.quoted_post.content}</p>
        </div>
      )}

      {/* Topic Bar (when hashtag present) */}
      {hashtag && (
        <button
          type="button"
          data-small-target
          onClick={e => { e.stopPropagation(); navigate(`/traders-hub?search=${encodeURIComponent(hashtag)}`); }}
          className="mt-2.5 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-muted/50 text-[0.72rem] text-muted-foreground hover:text-foreground transition-colors"
        >
          <span className="text-primary font-bold">#</span>
          <span className="truncate font-medium">{hashtag.slice(1)}</span>
        </button>
      )}

      {/* Moomoo Inline Top-3 Reaction Summary Bar */}
      {post.reaction_counts && Object.values(post.reaction_counts).some(n => (n || 0) > 0) && (
        <div className="mt-2.5">
          <ReactionChips
            counts={post.reaction_counts}
            selected={post.my_reaction}
            onSelect={r => onReact(post.id, r)}
            limit={4}
          />
        </div>
      )}

      {/* Moomoo 4-Action Footer Row */}
      <div className="mt-2 pt-1.5 border-t border-border/40 flex items-center justify-between">
        <CommunityReactionButton
          counts={post.reaction_counts || {}}
          selected={post.my_reaction}
          onSelect={r => onReact(post.id, r)}
        />
        <button
          type="button"
          data-small-target
          onClick={e => { e.stopPropagation(); onComment(post); }}
          className="flex items-center gap-1.5 h-8 px-1.5 text-muted-foreground hover:text-foreground transition-colors"
        >
          <MessageSquare className="h-[16px] w-[16px]" />
          <span className="text-[0.6875rem] font-medium tabular-nums"><RollingNumber value={post.comments_count || 0} /></span>
        </button>
        <button
          type="button"
          data-small-target
          onClick={e => { e.stopPropagation(); onShare(post); }}
          className="flex items-center gap-1.5 h-8 px-1.5 text-muted-foreground hover:text-foreground transition-colors"
        >
          <Share2 className="h-[16px] w-[16px]" />
          {post.reposts_count > 0 && (
            <span className="text-[0.6875rem] font-medium tabular-nums"><RollingNumber value={post.reposts_count} /></span>
          )}
        </button>
        <button
          type="button"
          data-small-target
          aria-label="Bookmark post"
          onClick={e => { e.stopPropagation(); onBookmark(post.id); }}
          className={`flex items-center h-8 px-1.5 transition-colors ${post.is_bookmarked ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
        >
          {post.is_bookmarked ? <BookmarkCheck className="h-[16px] w-[16px]" /> : <Bookmark className="h-[16px] w-[16px]" />}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild onClick={e => e.stopPropagation()}>
            <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" data-small-target aria-label="More options">
              <MoreHorizontal className="h-[16px] w-[16px]" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 rounded-xl border border-border bg-card shadow-none">
            {isOwn ? (
              <>
                {canEdit && <DropdownMenuItem onClick={e => { e.stopPropagation(); onEdit?.(post); }}><Pencil className="h-4 w-4 mr-2" />Edit post</DropdownMenuItem>}
                {onDelete && <DropdownMenuItem className="text-destructive" onClick={e => { e.stopPropagation(); onDelete(post.id); }}><Trash2 className="h-4 w-4 mr-2" />Delete post</DropdownMenuItem>}
                <DropdownMenuSeparator />
              </>
            ) : null}
            <DropdownMenuItem onClick={e => { e.stopPropagation(); copyLink(); }}><Link2 className="h-4 w-4 mr-2" />Copy link</DropdownMenuItem>
            {!isOwn && (
              <>
                <DropdownMenuItem onClick={e => { e.stopPropagation(); onHide?.(post.id); }}>
                  <EyeOff className="h-4 w-4 mr-2" />Not interested
                </DropdownMenuItem>
                <SafetyMenuItems authorId={post.user_id} postId={post.id} />
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Inline Comment Preview (Moomoo-style compact container) */}
      {post.comment_previews && post.comment_previews.length > 0 && (
        <div className="mt-2 rounded-lg bg-muted/40 px-2.5 py-2 space-y-1">
          {post.comment_previews.map(c => (
            <p key={c.id} className="text-[0.75rem] leading-snug truncate">
              <span className="font-bold text-foreground">{c.author_name}</span>
              <span className="text-muted-foreground">: {c.content}</span>
            </p>
          ))}
          {post.comments_count > post.comment_previews.length && (
            <button
              type="button"
              data-small-target
              onClick={e => { e.stopPropagation(); onComment(post); }}
              className="text-[0.72rem] font-semibold text-primary"
            >
              View all {post.comments_count} comments
            </button>
          )}
        </div>
      )}
    </article>
  );
});
