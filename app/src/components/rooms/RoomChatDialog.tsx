import { RollingNumber } from "@/components/shared/RollingNumber";
import { useState, useEffect, useRef, useCallback } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Send, X, Users, MessageSquare, Loader2, RefreshCw } from "lucide-react";
import { supabase, subscribeOwnedSnapshots } from "@/integrations/continua/browserClient";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import type { Room } from "@/hooks/useRooms";

import { SPACE_SIGNAL_PREFIX } from "@/lib/spaceSignal";
export { SPACE_SIGNAL_PREFIX };

interface RawRoomMessage {
  id: string;
  room_id: string;
  user_id: string;
  content: string;
  created_at: string;
}

interface AuthorProfile {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
}

interface Message extends RawRoomMessage {
  author?: AuthorProfile;
}

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  room: Room | null;
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function RoomChatDialog({ open, onOpenChange, room }: Props) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadedRoomId, setLoadedRoomId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [fullScreen, setFullScreen] = useState(false);
  const dragStartYRef = useRef<number | null>(null);
  const dragDeltaYRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const authorCacheRef = useRef<Map<string, AuthorProfile>>(new Map());
  const roomId = room?.id ?? null;
  const loading = Boolean(open && roomId && loadedRoomId !== roomId);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  const hydrateRows = useCallback(async (rows: RawRoomMessage[]): Promise<Message[]> => {
    const visible = rows.filter(
      (r) => typeof r.content === "string" && !r.content.startsWith(SPACE_SIGNAL_PREFIX),
    );
    const missingIds = [
      ...new Set(visible.map((r) => r.user_id).filter((id) => !authorCacheRef.current.has(id))),
    ];
    if (missingIds.length > 0) {
      const { data } = await supabase
        .from("profiles_public")
        .select("user_id, full_name, avatar_url")
        .in("user_id", missingIds);
      const profiles = (data ?? []) as AuthorProfile[];
      profiles.forEach((p) => authorCacheRef.current.set(p.user_id, p));
    }
    return visible
      .map((row) => ({ ...row, author: authorCacheRef.current.get(row.user_id) }))
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  }, []);

  const fetchMessages = useCallback(
    async (targetRoomId: string) => {
      try {
        const { data, error } = await supabase
          .from("room_messages")
          .select("*")
          .eq("room_id", targetRoomId)
          .order("created_at", { ascending: true })
          .limit(100);
        if (error) throw error;
        const hydrated = await hydrateRows((data ?? []) as RawRoomMessage[]);
        setMessages((prev) => {
          const grew = hydrated.length > prev.length;
          if (grew) setTimeout(() => scrollToBottom(prev.length > 0), 40);
          return hydrated;
        });
        setLoadError("");
      } catch {
        setLoadError("Could not load messages. Tap retry to refresh.");
      } finally {
        setLoadedRoomId(targetRoomId);
      }
    },
    [hydrateRows, scrollToBottom],
  );

  useEffect(() => {
    if (!open || !roomId) return;
    let active = true;
    let snapshotRevision = 0;

    // 1. Always fetch immediately via REST so messages load reliably even if
    // the private WebSocket proxy is slow or temporarily disconnected.
    void Promise.resolve().then(() => {
      if (active) return fetchMessages(roomId);
    });

    // 2. Also listen to push snapshots when the WebSocket is connected.
    let channel: unknown = null;
    try {
      channel = subscribeOwnedSnapshots(
        `room-${roomId}`,
        { table: "room_messages", filter: `room_id=eq.${roomId}` },
        async ({ rows }) => {
          const revision = ++snapshotRevision;
          const typedRows = rows as RawRoomMessage[];
          if (typedRows.some((row) => row.room_id !== roomId)) return;
          const hydrated = await hydrateRows(typedRows);
          if (!active || revision !== snapshotRevision) return;
          setMessages((prev) => {
            if (hydrated.length > prev.length) {
              setTimeout(() => scrollToBottom(prev.length > 0), 40);
            }
            return hydrated;
          });
          setLoadedRoomId(roomId);
          setLoadError("");
        },
        () => {
          // Do not overwrite working HTTP chat with a fatal disconnect banner;
          // the HTTP sync timer below keeps messages arriving smoothly.
        },
      );
    } catch {
      /* HTTP polling fallback handles updates seamlessly */
    }

    // 3. Lightweight HTTP reconciliation while dialog is open (5s cadence to conserve DB transfer).
    const pollId = window.setInterval(() => {
      if (active && document.visibilityState === "visible") {
        void fetchMessages(roomId);
      }
    }, 5000);

    return () => {
      active = false;
      snapshotRevision++;
      window.clearInterval(pollId);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [open, roomId, fetchMessages, hydrateRows, scrollToBottom]);

  const send = async () => {
    const text = input.trim();
    if (!text || !user || !roomId || sending) return;
    setSending(true);
    try {
      const { data, error } = await supabase
        .from("room_messages")
        .insert({ room_id: roomId, user_id: user.id, content: text })
        .select()
        .single();
      if (error) {
        toast({
          title: "Message not sent",
          description: "Please make sure you joined this room and try again.",
          variant: "destructive",
        });
        return;
      }
      setInput("");
      if (data) {
        const [hydrated] = await hydrateRows([data as RawRoomMessage]);
        if (hydrated) {
          setMessages((prev) =>
            prev.some((m) => m.id === hydrated.id) ? prev : [...prev, hydrated],
          );
          setTimeout(() => scrollToBottom(true), 40);
        }
      } else {
        void fetchMessages(roomId);
      }
    } finally {
      setSending(false);
    }
  };

  if (!room) return null;

  const finishDrag = () => {
    if (dragStartYRef.current == null) return;
    const delta = dragDeltaYRef.current;
    dragStartYRef.current = null;
    dragDeltaYRef.current = 0;
    if (delta < -28) {
      setFullScreen(true);
    } else if (delta > 32) {
      if (fullScreen) setFullScreen(false);
      else onOpenChange(false);
    } else {
      setFullScreen((prev) => !prev);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setFullScreen(false);
        onOpenChange(next);
      }}
    >
      <DialogContent
        hideClose
        fullScreen={fullScreen}
        style={
          fullScreen
            ? {
                paddingTop: "env(safe-area-inset-top, 0px)",
                paddingBottom: "env(safe-area-inset-bottom, 0px)",
              }
            : undefined
        }
        className={`p-0 flex flex-col overflow-hidden gap-0 transition-all duration-200 ${
          fullScreen
            ? "inset-0 w-screen max-w-none h-[100dvh] max-h-[100dvh] rounded-none border-0"
            : "max-w-lg h-[82dvh] rounded-2xl"
        }`}
      >
        {/* Draggable Full-Screen Handle Bar (Touch + Pointer) */}
        <div
          role="button"
          tabIndex={0}
          aria-label={fullScreen ? "Drag down to exit full screen" : "Drag up for full screen"}
          title={fullScreen ? "Drag down or tap to exit full screen" : "Drag up or tap for full screen"}
          onTouchStart={(e) => {
            dragStartYRef.current = e.touches[0]?.clientY ?? null;
            dragDeltaYRef.current = 0;
          }}
          onTouchMove={(e) => {
            if (dragStartYRef.current == null) return;
            const y = e.touches[0]?.clientY;
            if (y != null) dragDeltaYRef.current = y - dragStartYRef.current;
          }}
          onTouchEnd={finishDrag}
          onPointerDown={(e) => {
            if (e.pointerType === "touch") return;
            dragStartYRef.current = e.clientY;
            dragDeltaYRef.current = 0;
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.pointerType === "touch" || dragStartYRef.current == null) return;
            dragDeltaYRef.current = e.clientY - dragStartYRef.current;
          }}
          onPointerUp={(e) => {
            if (e.pointerType === "touch") return;
            finishDrag();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setFullScreen((prev) => !prev);
            }
          }}
          className="flex flex-col items-center justify-center pt-3 pb-1.5 bg-background cursor-ns-resize touch-none select-none shrink-0"
        >
          <span className="h-1.5 w-11 rounded-full bg-muted-foreground/35" />
        </div>

        <header className="flex items-center justify-between px-4 pt-1 pb-3 border-b border-border/70 bg-background">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-full flex items-center justify-center bg-primary/12 text-primary shrink-0">
              <MessageSquare className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-sm font-bold truncate">{room.name}</DialogTitle>
              <div className="text-[0.6875rem] text-muted-foreground flex items-center gap-1.5">
                <Users className="h-3 w-3" />
                <RollingNumber value={room.member_count} /> members
                <span>·</span>
                <span>{room.category}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Refresh messages"
              className="h-8 w-8 rounded-full"
              onClick={() => roomId && void fetchMessages(roomId)}
            >
              <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close room"
              className="h-8 w-8 rounded-full"
              onClick={() => onOpenChange(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto px-4 py-3 space-y-3"
        >
          {loadError && (
            <div role="status" className="flex items-center justify-between text-xs text-muted-foreground border-b border-border/50 pb-2">
              <span>{loadError}</span>
              <button
                type="button"
                className="font-semibold text-primary underline"
                onClick={() => roomId && void fetchMessages(roomId)}
              >
                Retry
              </button>
            </div>
          )}

          {loading && messages.length === 0 ? (
            <div className="text-center text-sm text-muted-foreground py-12">
              <Loader2 className="h-5 w-5 animate-spin mx-auto text-primary" />
            </div>
          ) : messages.length === 0 ? (
            <div className="text-center text-xs text-muted-foreground py-12">
              No messages yet — start the discussion below.
            </div>
          ) : (
            messages.map((m) => {
              const own = m.user_id === user?.id;
              return (
                <div key={m.id} className={`flex gap-2.5 ${own ? "flex-row-reverse" : ""}`}>
                  <Avatar className="h-7 w-7 shrink-0 mt-0.5">
                    <AvatarImage src={m.author?.avatar_url || ""} />
                    <AvatarFallback className="text-[0.625rem] font-semibold bg-primary/10 text-primary">
                      {(m.author?.full_name || "U").slice(0, 1).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className={`max-w-[78%] ${own ? "items-end" : "items-start"} flex flex-col`}>
                    <div className="flex items-center gap-1.5 text-[0.625rem] text-muted-foreground px-1 mb-0.5">
                      <span className="font-medium">{own ? "You" : m.author?.full_name || "Investor"}</span>
                      <span>·</span>
                      <span className="tabular-nums">{formatMessageTime(m.created_at)}</span>
                    </div>
                    <div
                      className={`px-3 py-2 rounded-2xl text-[0.8125rem] leading-snug break-words ${
                        own
                          ? "bg-primary text-primary-foreground rounded-br-sm"
                          : "bg-muted/70 text-foreground rounded-bl-sm"
                      }`}
                    >
                      {m.content}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="p-3 border-t border-border/70 bg-background flex items-center gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={user ? "Write a message…" : "Sign in to chat"}
            disabled={!user || sending}
            className="rounded-full bg-muted/50 border-0 text-sm"
          />
          <Button
            type="button"
            size="icon"
            aria-label="Send message"
            className="h-9 w-9 rounded-full shrink-0 bg-primary text-primary-foreground"
            onClick={() => void send()}
            disabled={!user || sending || !input.trim()}
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
