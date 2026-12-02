import { useEffect, useId, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/continua/browserClient';
import { useAuth } from './useAuth';

export interface NotificationActor {
  user_id: string;
  full_name: string | null;
  handle: string | null;
  avatar_url: string | null;
}

export interface AppNotification {
  id: string;
  user_id: string;
  actor_id: string | null;
  type: string; // like, comment, reply, repost, follow, mention, alert, news, system
  feature: string; // tradershub, social, alerts, news, portfolio, system
  title: string;
  message: string;
  action_url: string | null;
  entity_id: string | null;
  entity_type: string | null;
  read: boolean;
  created_at: string;
  actor?: NotificationActor | null;
}

// Track seen notification IDs per signed-in user across mounted hooks so live
// arrivals pop one clean toast / optional browser notification without
// re-alerting on initial page load.
const seenByUser = new Map<string, Set<string>>();
const BROWSER_NOTIF_PREF_KEY = 'continua.notifications.browser.v1';

export function isBrowserNotificationOptedIn(): boolean {
  try {
    return localStorage.getItem(BROWSER_NOTIF_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setBrowserNotificationOptIn(enabled: boolean): void {
  try {
    localStorage.setItem(BROWSER_NOTIF_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    /* ignore storage errors */
  }
}

function notifyArrivals(userId: string, rows: AppNotification[]) {
  const existing = seenByUser.get(userId);
  if (!existing) {
    seenByUser.set(userId, new Set(rows.map((r) => r.id)));
    return;
  }
  const freshUnread = rows.filter((r) => !r.read && !existing.has(r.id));
  rows.forEach((r) => existing.add(r.id));
  if (freshUnread.length === 0) return;

  const latest = freshUnread[0];
  toast(latest.title, {
    description:
      freshUnread.length > 1
        ? `${latest.message} (+${freshUnread.length - 1} more)`
        : latest.message,
  });

  if (
    isBrowserNotificationOptedIn() &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'granted'
  ) {
    try {
      new Notification(latest.title, {
        body: latest.message,
        tag: `continua-notif-${latest.id}`,
      });
    } catch {
      /* Browser blocked Notification constructor (e.g. mobile Safari) */
    }
  }
}

const actorProfileCache = new Map<string, NotificationActor>();

async function attachActors(rows: AppNotification[]): Promise<AppNotification[]> {
  const actorIds = [...new Set(rows.map((r) => r.actor_id).filter((id): id is string => !!id))];
  if (actorIds.length === 0) return rows;
  const missing = actorIds.filter((id) => !actorProfileCache.has(id));
  if (missing.length > 0) {
    const { data } = await supabase
      .from('profiles_public')
      .select('user_id, full_name, handle, avatar_url')
      .in('user_id', missing);
    const profiles = (data ?? []) as NotificationActor[];
    profiles.forEach((p) => actorProfileCache.set(p.user_id, p));
  }
  return rows.map((r) => ({ ...r, actor: r.actor_id ? actorProfileCache.get(r.actor_id) || null : null }));
}

export function useNotifications() {
  const { user } = useAuth();
  const client = useQueryClient();
  const instanceId = useId();
  const ownerId = user?.id;
  const key = useMemo(() => ['continua', 'notifications', ownerId] as const, [ownerId]);

  const result = useQuery({
    queryKey: key,
    enabled: !!ownerId,
    staleTime: 45_000,
    // Lightweight HTTP reconciliation fallback (60s visible-only) to conserve DB transfer.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from('notifications')
        .select('id, user_id, actor_id, type, feature, title, message, action_url, entity_id, entity_type, read, created_at')
        .eq('user_id', ownerId!)
        .order('created_at', { ascending: false })
        .limit(100)
        .abortSignal(signal);
      if (error) throw error;
      const hydrated = await attachActors((data ?? []) as unknown as AppNotification[]);
      notifyArrivals(ownerId!, hydrated);
      return hydrated;
    },
  });

  const notifications = ownerId ? result.data ?? [] : [];
  const loading = !!ownerId && result.isLoading;

  useEffect(() => {
    if (!ownerId) return;
    const changed = () => {
      client.setQueryData(key, []);
      void client.invalidateQueries({ queryKey: key });
    };
    window.addEventListener('continua:community-safety-changed', changed);
    return () => window.removeEventListener('continua:community-safety-changed', changed);
  }, [client, ownerId, key]);

  useEffect(() => {
    if (!ownerId) return;
    const channel = supabase
      .channel(`notifications-${ownerId}-${instanceId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${ownerId}` },
        () => {
          void client.invalidateQueries({ queryKey: key });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [ownerId, instanceId, client, key]);

  const fetch = () => result.refetch();

  // Optimistically update every mounted inbox/badge immediately and roll back on failure.
  const persist = async (
    request: PromiseLike<{ error: unknown }>,
    update: (rows: AppNotification[]) => AppNotification[],
  ) => {
    const previous = client.getQueryData<AppNotification[]>(key);
    await client.cancelQueries({ queryKey: key });
    client.setQueryData<AppNotification[]>(key, (rows) => update(rows ?? []));
    try {
      const { error } = await request;
      if (error) throw error;
    } catch {
      client.setQueryData<AppNotification[]>(key, previous);
      toast.error("Couldn't update notifications. Please try again.");
    }
  };

  const markAsRead = async (id: string) => {
    if (!ownerId) return;
    await persist(
      supabase.from('notifications').update({ read: true }).eq('id', id).eq('user_id', ownerId),
      (rows) => rows.map((n) => (n.id === id ? { ...n, read: true } : n)),
    );
  };

  const markAllAsRead = async () => {
    if (!ownerId) return;
    await persist(
      supabase.from('notifications').update({ read: true }).eq('user_id', ownerId).eq('read', false),
      (rows) => rows.map((n) => ({ ...n, read: true })),
    );
  };

  const remove = async (id: string) => {
    if (!ownerId) return;
    await persist(
      supabase.from('notifications').delete().eq('id', id).eq('user_id', ownerId),
      (rows) => rows.filter((n) => n.id !== id),
    );
  };

  const clearAll = async () => {
    if (!ownerId) return;
    await persist(
      supabase.from('notifications').delete().eq('user_id', ownerId),
      () => [],
    );
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  return {
    notifications,
    loading,
    unreadCount,
    markAsRead,
    markAllAsRead,
    remove,
    clearAll,
    refetch: fetch,
  };
}
