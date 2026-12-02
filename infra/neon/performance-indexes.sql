-- Continua Performance Indexes (App-Performance Toolkit #17)
-- Safe for live production execution: uses CREATE INDEX CONCURRENTLY IF NOT EXISTS.
-- NOTE: CREATE INDEX CONCURRENTLY cannot run inside an explicit BEGIN/COMMIT block;
-- run with psql -v ON_ERROR_STOP=1 -f infra/neon/performance-indexes.sql against Neon.

-- 1. User profile & author-scoped TradersHub feed (WHERE user_id = $1 ORDER BY created_at DESC, id DESC)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_posts_user_created_id
  ON public.posts (user_id, created_at DESC, id DESC);

-- 2. User portfolio holdings ordered by recency
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_portfolios_user_created
  ON public.portfolios (user_id, created_at DESC);

-- 3. User watchlist items & ordered folders
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_watchlists_user_created
  ON public.watchlists (user_id, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_watchlist_folders_user_sort
  ON public.watchlist_folders (user_id, sort_order ASC, created_at ASC);

-- 4. Portfolio daily snapshots (DISTINCT ON (snapshot_date) ORDER BY snapshot_date, created_at DESC, id DESC)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_portfolio_snapshots_user_date_latest
  ON public.portfolio_snapshots (user_id, snapshot_date, created_at DESC, id DESC);

-- 5. Inline comment previews per post (ORDER BY created_at DESC, id DESC LIMIT 2)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_post_comments_post_created_id
  ON public.post_comments (post_id, created_at DESC, id DESC);

-- 6. Fast EXISTS lookups for likes, reposts, bookmarks, reactions on community feed
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_post_likes_post_user
  ON public.post_likes (post_id, user_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_post_reposts_post_user
  ON public.post_reposts (post_id, user_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_post_bookmarks_post_user
  ON public.post_bookmarks (post_id, user_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_post_reactions_post_user
  ON public.post_reactions (post_id, user_id);

-- 7. Rooms listing & user membership checks
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_rooms_created_desc
  ON public.rooms (created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_room_members_user_room
  ON public.room_members (user_id, room_id);
