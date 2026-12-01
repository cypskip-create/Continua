import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "@/integrations/continua/browserClient";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { SPACE_SIGNAL_PREFIX } from "@/components/rooms/RoomChatDialog";
import {
  SPACE_AUDIO_SAMPLE_RATE,
  downsampleToTargetRate,
  encodeMuLawBase64,
  decodeMuLawBase64,
} from "@/lib/spaceAudioCodec";
import type { Room } from "@/hooks/useRooms";

export interface SpaceProfile {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  handle: string | null;
}

export type SpaceRole = "host" | "cohost" | "speaker" | "listener";

export interface SpaceParticipant {
  id: string;
  room_id: string;
  user_id: string;
  role: SpaceRole;
  handRaised: boolean;
  micLive: boolean;
  profile?: SpaceProfile;
}

export interface LiveSpaceContextValue {
  activeRoom: Room | null;
  expanded: boolean;
  connected: boolean;
  participants: SpaceParticipant[];
  isHost: boolean;
  isCoHost: boolean;
  canModerate: boolean;
  canSpeak: boolean;
  cohostCount: number;
  handRaised: boolean;
  micEnabled: boolean;
  micLevel: number;
  remoteSpeakingIds: Record<string, number>;
  remoteAudioCount: number;
  audioBlocked: boolean;
  floatingEmoji: { id: string; emoji: string; who: string } | null;
  joinSpace: (room: Room) => Promise<void>;
  expandSpace: () => void;
  minimizeSpace: () => void;
  toggleMic: () => Promise<void>;
  toggleHand: () => Promise<void>;
  promoteCoHost: (targetUserId: string) => Promise<void>;
  demoteCoHost: (targetUserId: string) => Promise<void>;
  promoteSpeaker: (targetUserId: string) => Promise<void>;
  demoteSpeaker: (targetUserId: string) => Promise<void>;
  sendReaction: (emoji: string) => void;
  unlockAudio: () => void;
  leaveSpace: () => Promise<void>;
  endSpace: () => Promise<void>;
}

interface OutgoingAudioFrame {
  seq: number;
  sampleRate: number;
  level: number;
  data: string;
}

interface HttpSyncPayload {
  ended?: boolean;
  hostId?: string;
  participants?: SpaceParticipant[];
  events?: Array<Record<string, unknown>>;
  audioFrames?: Array<{ from: string; sampleRate: number; level: number; data: string }>;
  eventCursor?: number;
  audioCursor?: number;
}

interface RawMemberRow {
  id: string;
  room_id: string;
  user_id: string;
  role: string;
}

interface RawSignalRow {
  id: string;
  room_id: string;
  user_id: string;
  content: string;
  created_at: string;
}

const LiveSpaceContext = createContext<LiveSpaceContextValue | null>(null);

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

function spaceSocketUrl(): string {
  const endpoint = new URL("/api/v1/events", window.location.origin);
  endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
  return endpoint.href;
}

async function callSpaceHttp<T = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown> = {},
): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const sessionRes = await supabase.auth.getSession();
    const token = sessionRes?.data?.session?.access_token;
    if (!token) return { ok: false, status: 401, data: null };
    const res = await fetch(`${window.location.origin}/api/v1/spaces/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-User-Token": token,
      },
      body: JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    const text = await res.text();
    let parsed: T | null = null;
    try {
      parsed = text ? (JSON.parse(text) as T) : null;
    } catch {
      parsed = null;
    }
    return { ok: res.ok, status: res.status, data: parsed };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

export function LiveSpaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const userId = user?.id ?? null;

  const [activeRoom, setActiveRoom] = useState<Room | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [connected, setConnected] = useState(false);
  const [participants, setParticipants] = useState<SpaceParticipant[]>([]);
  const [micEnabled, setMicEnabled] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [remoteSpeakingIds, setRemoteSpeakingIds] = useState<Record<string, number>>({});
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [floatingEmoji, setFloatingEmoji] = useState<{ id: string; emoji: string; who: string } | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const socketReadyRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const activeRoomRef = useRef<Room | null>(null);

  // HTTP hub fallback & Tier-3 DB resilience (when backend is mid-deploy and /api/v1/spaces returns 404)
  const httpEventCursorRef = useRef(0);
  const httpAudioCursorRef = useRef(0);
  const pendingHttpAudioRef = useRef<OutgoingAudioFrame | null>(null);
  const anySpeakerLiveRef = useRef(false);
  const dbFallbackModeRef = useRef(false);
  const dbProfileCacheRef = useRef<Map<string, SpaceProfile>>(new Map());
  const dbSeenEventIdsRef = useRef<Set<string>>(new Set());

  // Microphone capture refs
  const localStreamRef = useRef<MediaStream | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const captureProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const captureBufferRef = useRef<Float32Array[]>([]);
  const captureSampleCountRef = useRef(0);
  const audioSeqRef = useRef(0);
  const micEnabledRef = useRef(false);

  // Remote audio playback refs
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const playbackCursorRef = useRef<Map<string, number>>(new Map());
  const speakingTimersRef = useRef<Map<string, number>>(new Map());
  const reactionSeqRef = useRef(0);

  const roomId = activeRoom?.id ?? null;
  const isHost = Boolean(activeRoom && userId && activeRoom.creator_id === userId);
  const selfParticipant = participants.find((p) => p.user_id === userId);
  const isCoHost = Boolean(!isHost && selfParticipant?.role === "cohost");
  const canModerate = isHost || isCoHost;
  const canSpeak = isHost || isCoHost || selfParticipant?.role === "speaker";
  const cohostCount = participants.filter((p) => p.role === "cohost").length;
  const handRaised = Boolean(!canSpeak && selfParticipant?.handRaised);
  const remoteAudioCount = useMemo(
    () =>
      participants.filter(
        (p) =>
          p.user_id !== userId &&
          (p.role === "host" || p.role === "cohost" || p.role === "speaker") &&
          p.micLive,
      ).length,
    [participants, userId],
  );

  const sendSocket = useCallback((payload: Record<string, unknown>): boolean => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !socketReadyRef.current) return false;
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }, []);

  const postCompactDbSignal = useCallback(
    async (targetRoomId: string, payload: Record<string, unknown>) => {
      if (!userId) return;
      const content = SPACE_SIGNAL_PREFIX + JSON.stringify(payload);
      if (content.length > 1800) return; // Always respect room_messages_content_length <= 2000
      await supabase.from("room_messages").insert({
        room_id: targetRoomId,
        user_id: userId,
        content,
      });
    },
    [userId],
  );

  const stopLocalAudio = useCallback(() => {
    micEnabledRef.current = false;
    pendingHttpAudioRef.current = null;
    captureBufferRef.current = [];
    captureSampleCountRef.current = 0;
    if (captureProcessorRef.current) {
      captureProcessorRef.current.onaudioprocess = null;
      try {
        captureProcessorRef.current.disconnect();
      } catch {
        /* ignore */
      }
      captureProcessorRef.current = null;
    }
    if (captureCtxRef.current) {
      void captureCtxRef.current.close().catch(() => {});
      captureCtxRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setMicEnabled(false);
    setMicLevel(0);
  }, []);

  const stopRemotePlayback = useCallback(() => {
    playbackCursorRef.current.clear();
    for (const timer of speakingTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    speakingTimersRef.current.clear();
    setRemoteSpeakingIds({});
    setAudioBlocked(false);
  }, []);

  const closeSpaceSocket = useCallback(() => {
    socketReadyRef.current = false;
    if (reconnectTimerRef.current != null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (heartbeatTimerRef.current != null) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    const ws = socketRef.current;
    socketRef.current = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
  }, []);

  const teardownSpace = useCallback(() => {
    activeRoomRef.current = null;
    anySpeakerLiveRef.current = false;
    dbFallbackModeRef.current = false;
    dbSeenEventIdsRef.current.clear();
    httpEventCursorRef.current = 0;
    httpAudioCursorRef.current = 0;
    stopLocalAudio();
    stopRemotePlayback();
    closeSpaceSocket();
    setConnected(false);
    setParticipants([]);
    setFloatingEmoji(null);
    setActiveRoom(null);
    setExpanded(false);
  }, [stopLocalAudio, stopRemotePlayback, closeSpaceSocket]);

  const unlockAudio = useCallback(() => {
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return;
    try {
      let ctx = playbackCtxRef.current;
      if (!ctx || ctx.state === "closed") {
        ctx = new AudioCtx();
        playbackCtxRef.current = ctx;
      }
      if (ctx.state === "suspended") {
        void ctx
          .resume()
          .then(() => {
            if (playbackCtxRef.current?.state === "running") {
              setAudioBlocked(false);
            }
          })
          .catch(() => setAudioBlocked(true));
      } else {
        setAudioBlocked(false);
      }
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      setAudioBlocked(true);
    }
  }, []);

  const playRemoteAudioChunk = useCallback(
    (fromUserId: string, sampleRate: number, base64Data: string, level: number) => {
      const AudioCtx = getAudioContextCtor();
      if (!AudioCtx) return;

      let ctx = playbackCtxRef.current;
      if (!ctx || ctx.state === "closed") {
        try {
          ctx = new AudioCtx();
          playbackCtxRef.current = ctx;
        } catch {
          setAudioBlocked(true);
          return;
        }
      }

      if (ctx.state !== "running") {
        void ctx
          .resume()
          .then(() => {
            if (playbackCtxRef.current?.state === "running") setAudioBlocked(false);
          })
          .catch(() => setAudioBlocked(true));
        setAudioBlocked(true);
        return;
      }

      try {
        const samples = decodeMuLawBase64(base64Data);
        if (!samples.length) return;
        const buffer = ctx.createBuffer(1, samples.length, sampleRate);
        buffer.copyToChannel(samples, 0);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);

        const now = ctx.currentTime;
        let startAt = playbackCursorRef.current.get(fromUserId) ?? 0;
        if (startAt < now + 0.015 || startAt > now + 1.4) {
          startAt = now + 0.06;
        }
        source.start(startAt);
        playbackCursorRef.current.set(fromUserId, startAt + buffer.duration);
        setAudioBlocked(false);

        if (level > 4) {
          setRemoteSpeakingIds((prev) => ({ ...prev, [fromUserId]: level }));
          const prevTimer = speakingTimersRef.current.get(fromUserId);
          if (prevTimer != null) window.clearTimeout(prevTimer);
          const timer = window.setTimeout(() => {
            speakingTimersRef.current.delete(fromUserId);
            setRemoteSpeakingIds((prev) => {
              if (!(fromUserId in prev)) return prev;
              const next = { ...prev };
              delete next[fromUserId];
              return next;
            });
          }, 900);
          speakingTimersRef.current.set(fromUserId, timer);
        }
      } catch {
        /* ignore malformed chunk */
      }
    },
    [],
  );

  // Tear down space automatically when user signs out
  useEffect(() => {
    const onCleared = () => teardownSpace();
    window.addEventListener("continua:session-cleared", onCleared);
    return () => window.removeEventListener("continua:session-cleared", onCleared);
  }, [teardownSpace]);

  // 3-Tier Live Space session: WebSocket primary -> HTTP Space Hub -> automatic DB fallback if backend is deploying
  useEffect(() => {
    if (!roomId || !userId || !activeRoom) return;
    activeRoomRef.current = activeRoom;
    let cancelled = false;
    let pollTimer: number | null = null;
    let syncInFlight = false;
    const creatorId = activeRoom.creator_id;

    const handleEndedFromServer = () => {
      teardownSpace();
      window.dispatchEvent(new CustomEvent("continua:room-ended", { detail: { roomId } }));
      window.dispatchEvent(new Event("continua:rooms-changed"));
      toast({
        title: "Live Space ended",
        description: "The host has ended this Live Audio Space.",
      });
    };

    const applyParticipants = (nextParticipants: SpaceParticipant[]) => {
      setParticipants(nextParticipants);
      anySpeakerLiveRef.current = nextParticipants.some(
        (p) => (p.role === "host" || p.role === "cohost" || p.role === "speaker") && p.micLive,
      );
      const selfNow = nextParticipants.find((p) => p.user_id === userId);
      const stillAllowedToSpeak =
        userId === creatorId || selfNow?.role === "cohost" || selfNow?.role === "speaker";
      if (!stillAllowedToSpeak && micEnabledRef.current) {
        stopLocalAudio();
        if (!sendSocket({ action: "space_mic", roomId, muted: true })) {
          if (dbFallbackModeRef.current) {
            void postCompactDbSignal(roomId, { kind: "mic", muted: true });
          } else {
            void callSpaceHttp(`${roomId}/mic`, { muted: true });
          }
        }
      }
    };

    const handleSpaceEvent = (msg: Record<string, unknown>) => {
      if (msg.type === "space_hand_request") {
        const profile = msg.profile as SpaceProfile | undefined;
        const requester = profile?.full_name || "A listener";
        toast({
          title: `${requester} requested the mic`,
          description: "Tap Approve in Requests to speak to bring them on stage.",
        });
        return;
      }
      if (msg.type === "space_role_changed") {
        if (msg.role === "cohost") {
          toast({
            title: "You're now a Co-Host!",
            description: "You can speak, approve mic requests, and manage speakers on stage.",
          });
        } else if (msg.role === "speaker") {
          toast({
            title: "You're on stage!",
            description: "Tap Unmute below to start speaking.",
          });
        } else if (msg.role === "listener") {
          stopLocalAudio();
          toast({
            title: "Moved to listeners",
            description: "You were moved back to the audience.",
          });
        }
        return;
      }
      if (msg.type === "space_react" && typeof msg.emoji === "string") {
        reactionSeqRef.current += 1;
        setFloatingEmoji({
          id: `ev-${reactionSeqRef.current}`,
          emoji: msg.emoji,
          who: typeof msg.from === "string" ? msg.from : "",
        });
      }
    };

    const runDbFallbackSync = async () => {
      const [roomRes, memberRes, msgRes] = await Promise.all([
        supabase.from("rooms").select("id, is_live").eq("id", roomId).maybeSingle(),
        supabase.from("room_members").select("id, room_id, user_id, role").eq("room_id", roomId),
        supabase
          .from("room_messages")
          .select("id, room_id, user_id, content, created_at")
          .eq("room_id", roomId)
          .order("created_at", { ascending: false })
          .limit(60),
      ]);
      if (cancelled || activeRoomRef.current?.id !== roomId) return;

      const roomRow = roomRes.data as { id: string; is_live: boolean } | null;
      const rows = ((msgRes.data ?? []) as RawSignalRow[]).reverse();

      const roleMap = new Map<string, SpaceRole>();
      roleMap.set(creatorId, "host");
      const handSet = new Set<string>();
      const micSet = new Set<string>();
      let endedBySignal = false;

      for (const row of rows) {
        if (typeof row.content !== "string" || !row.content.startsWith(SPACE_SIGNAL_PREFIX)) continue;
        let env: Record<string, unknown>;
        try {
          env = JSON.parse(row.content.slice(SPACE_SIGNAL_PREFIX.length)) as Record<string, unknown>;
        } catch {
          continue;
        }
        const actor = row.user_id;
        const actorRole = roleMap.get(actor) ?? (actor === creatorId ? "host" : "listener");
        if (env.kind === "end" && actor === creatorId) {
          endedBySignal = true;
        } else if (env.kind === "role" && typeof env.target === "string" && typeof env.role === "string") {
          const targetRole = env.role as SpaceRole;
          const canChange =
            actor === creatorId ||
            (actorRole === "cohost" && (targetRole === "speaker" || targetRole === "listener") && env.target !== creatorId);
          if (canChange && env.target !== creatorId) {
            roleMap.set(env.target, targetRole);
            if (targetRole === "listener") micSet.delete(env.target);
            else handSet.delete(env.target);
          }
        } else if (env.kind === "hand") {
          if (env.raised) handSet.add(actor);
          else handSet.delete(actor);
        } else if (env.kind === "mic") {
          if (env.muted === false) micSet.add(actor);
          else micSet.delete(actor);
        } else if (env.kind === "leave") {
          handSet.delete(actor);
          micSet.delete(actor);
        } else if (env.kind === "react" && typeof env.emoji === "string" && !dbSeenEventIdsRef.current.has(row.id)) {
          dbSeenEventIdsRef.current.add(row.id);
          handleSpaceEvent({ type: "space_react", from: actor, emoji: env.emoji });
        }
      }

      if ((roomRow && roomRow.is_live === false) || endedBySignal) {
        handleEndedFromServer();
        return;
      }

      const memberRows = (memberRes.data ?? []) as RawMemberRow[];
      const allIds = [...new Set([...memberRows.map((m) => m.user_id), creatorId, userId])];
      const missing = allIds.filter((id) => !dbProfileCacheRef.current.has(id));
      if (missing.length > 0) {
        const { data: profs } = await supabase
          .from("profiles_public")
          .select("user_id, full_name, avatar_url, handle")
          .in("user_id", missing);
        ((profs ?? []) as SpaceProfile[]).forEach((p) => dbProfileCacheRef.current.set(p.user_id, p));
      }
      if (cancelled || activeRoomRef.current?.id !== roomId) return;

      const memberIds = new Set(memberRows.map((m) => m.user_id));
      if (!memberIds.has(userId)) memberIds.add(userId);
      const hydrated: SpaceParticipant[] = [...memberIds].map((uid) => {
        const role: SpaceRole = uid === creatorId ? "host" : roleMap.get(uid) ?? "listener";
        return {
          id: `${roomId}:${uid}`,
          room_id: roomId,
          user_id: uid,
          role,
          handRaised: role === "listener" && handSet.has(uid),
          micLive: (role === "host" || role === "cohost" || role === "speaker") && micSet.has(uid),
          profile: dbProfileCacheRef.current.get(uid),
        };
      });
      hydrated.sort((a, b) => {
        const rank = (r: SpaceRole) => (r === "host" ? 0 : r === "cohost" ? 1 : r === "speaker" ? 2 : 3);
        return rank(a.role) - rank(b.role);
      });
      setConnected(true);
      applyParticipants(hydrated);
    };

    const scheduleSync = (delayMs?: number) => {
      if (cancelled || activeRoomRef.current?.id !== roomId) return;
      if (pollTimer != null) window.clearTimeout(pollTimer);
      const delay =
        delayMs ??
        (dbFallbackModeRef.current
          ? 2500
          : micEnabledRef.current || anySpeakerLiveRef.current
            ? 1050
            : 2500);
      pollTimer = window.setTimeout(() => {
        void runSync();
      }, delay);
    };

    const runSync = async () => {
      if (cancelled || activeRoomRef.current?.id !== roomId) return;
      if (socketReadyRef.current) {
        scheduleSync(4000);
        return;
      }
      if (syncInFlight) {
        scheduleSync();
        return;
      }
      syncInFlight = true;
      const outgoing = pendingHttpAudioRef.current;
      pendingHttpAudioRef.current = null;

      try {
        if (dbFallbackModeRef.current) {
          await runDbFallbackSync();
          return;
        }
        const res = await callSpaceHttp<HttpSyncPayload>(`${roomId}/sync`, {
          sinceEventSeq: httpEventCursorRef.current,
          sinceAudioSeq: httpAudioCursorRef.current,
          audio: outgoing,
        });
        if (cancelled || activeRoomRef.current?.id !== roomId) return;
        if (res.status === 404) {
          dbFallbackModeRef.current = true;
          await runDbFallbackSync();
          return;
        }
        if (res.ok && res.data) {
          if (res.data.ended) {
            handleEndedFromServer();
            return;
          }
          setConnected(true);
          if (typeof res.data.eventCursor === "number") httpEventCursorRef.current = res.data.eventCursor;
          if (typeof res.data.audioCursor === "number") httpAudioCursorRef.current = res.data.audioCursor;
          if (Array.isArray(res.data.participants)) applyParticipants(res.data.participants);
          if (Array.isArray(res.data.events)) {
            for (const ev of res.data.events) handleSpaceEvent(ev);
          }
          if (Array.isArray(res.data.audioFrames)) {
            for (const frame of res.data.audioFrames) {
              if (frame.from && frame.from !== userId && frame.data) {
                playRemoteAudioChunk(
                  frame.from,
                  frame.sampleRate || SPACE_AUDIO_SAMPLE_RATE,
                  frame.data,
                  frame.level || 0,
                );
              }
            }
          }
        }
      } finally {
        syncInFlight = false;
        scheduleSync();
      }
    };

    // 1. Immediate join via HTTP Space hub (automatically drops to Tier-3 DB sync if Render returns 404 during deploy)
    void (async () => {
      const joined = await callSpaceHttp<HttpSyncPayload>(`${roomId}/join`);
      if (cancelled || activeRoomRef.current?.id !== roomId) return;
      if (joined.status === 404) {
        dbFallbackModeRef.current = true;
        // Ensure valid DB room_members row exists so member_count and compact signals work
        await supabase.from("room_members").upsert(
          { room_id: roomId, user_id: userId, role: creatorId === userId ? "host" : "member" },
          { onConflict: "room_id,user_id", ignoreDuplicates: true },
        );
        await runDbFallbackSync();
        scheduleSync(2500);
        return;
      }
      if (joined.ok && joined.data) {
        if (joined.data.ended) {
          handleEndedFromServer();
          return;
        }
        setConnected(true);
        if (typeof joined.data.eventCursor === "number") httpEventCursorRef.current = joined.data.eventCursor;
        if (typeof joined.data.audioCursor === "number") httpAudioCursorRef.current = joined.data.audioCursor;
        if (Array.isArray(joined.data.participants)) applyParticipants(joined.data.participants);
      }
      scheduleSync(1200);
    })();

    // 2. Open real-time WebSocket /api/v1/events for instant <50ms state & wideband audio
    const connectSpace = async () => {
      if (cancelled || activeRoomRef.current?.id !== roomId) return;
      closeSpaceSocket();

      const sessionRes = await supabase.auth.getSession();
      const token = sessionRes?.data?.session?.access_token;
      if (!token || cancelled || activeRoomRef.current?.id !== roomId) return;

      let ws: WebSocket;
      try {
        ws = new WebSocket(spaceSocketUrl());
      } catch {
        return;
      }
      socketRef.current = ws;

      ws.onopen = () => {
        if (cancelled || socketRef.current !== ws) {
          ws.close();
          return;
        }
        ws.send(JSON.stringify({ action: "authenticate_user", token }));
      };

      ws.onmessage = (event) => {
        if (cancelled || socketRef.current !== ws) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === "authenticated_user") {
          socketReadyRef.current = true;
          dbFallbackModeRef.current = false;
          reconnectAttemptRef.current = 0;
          setConnected(true);
          ws.send(JSON.stringify({ action: "space_join", roomId }));
          if (micEnabledRef.current) {
            ws.send(JSON.stringify({ action: "space_mic", roomId, muted: false }));
          }
          if (heartbeatTimerRef.current != null) window.clearInterval(heartbeatTimerRef.current);
          heartbeatTimerRef.current = window.setInterval(async () => {
            if (cancelled || socketRef.current !== ws || ws.readyState !== WebSocket.OPEN) return;
            const refreshed = await supabase.auth.getSession().catch(() => null);
            const nextToken = refreshed?.data?.session?.access_token;
            if (nextToken && socketRef.current === ws && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ action: "authenticate_user", token: nextToken }));
            }
          }, 25_000);
          return;
        }

        if (msg.type === "space_state" && msg.roomId === roomId && Array.isArray(msg.participants)) {
          applyParticipants(msg.participants as SpaceParticipant[]);
          return;
        }

        if (msg.type === "space_audio" && msg.roomId === roomId) {
          const from = typeof msg.from === "string" ? msg.from : "";
          const data = typeof msg.data === "string" ? msg.data : "";
          const rate = typeof msg.sampleRate === "number" ? msg.sampleRate : SPACE_AUDIO_SAMPLE_RATE;
          const level = typeof msg.level === "number" ? msg.level : 0;
          if (from && from !== userId && data) {
            playRemoteAudioChunk(from, rate, data, level);
          }
          return;
        }

        if (msg.type === "space_ended" && msg.roomId === roomId) {
          handleEndedFromServer();
          return;
        }

        if (msg.roomId === roomId) {
          handleSpaceEvent(msg);
        }
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
      };

      ws.onclose = () => {
        if (cancelled || socketRef.current !== ws) return;
        socketRef.current = null;
        socketReadyRef.current = false;
        if (heartbeatTimerRef.current != null) {
          window.clearInterval(heartbeatTimerRef.current);
          heartbeatTimerRef.current = null;
        }
        scheduleSync(350);
        if (activeRoomRef.current?.id === roomId && reconnectAttemptRef.current < 4) {
          const delay = Math.min(15_000, 1500 * 2 ** reconnectAttemptRef.current++);
          reconnectTimerRef.current = window.setTimeout(() => {
            if (!cancelled && activeRoomRef.current?.id === roomId) {
              void connectSpace();
            }
          }, delay);
        }
      };
    };

    void connectSpace();

    return () => {
      cancelled = true;
      if (pollTimer != null) window.clearTimeout(pollTimer);
      closeSpaceSocket();
    };
  }, [
    roomId,
    userId,
    activeRoom,
    closeSpaceSocket,
    playRemoteAudioChunk,
    postCompactDbSignal,
    sendSocket,
    stopLocalAudio,
    teardownSpace,
    toast,
  ]);

  const joinSpace = useCallback(
    async (room: Room) => {
      if (!userId) return;
      unlockAudio();

      if (activeRoomRef.current?.id === room.id) {
        setExpanded(true);
        return;
      }

      if (activeRoomRef.current) {
        const prevId = activeRoomRef.current.id;
        if (!sendSocket({ action: "space_leave", roomId: prevId })) {
          void callSpaceHttp(`${prevId}/leave`);
        }
        teardownSpace();
      }

      setParticipants([
        {
          id: `${room.id}:${userId}`,
          room_id: room.id,
          user_id: userId,
          role: room.creator_id === userId ? "host" : "listener",
          handRaised: false,
          micLive: false,
        },
      ]);
      activeRoomRef.current = { ...room, is_member: true };
      setActiveRoom({ ...room, is_member: true });
      setExpanded(true);
    },
    [sendSocket, teardownSpace, unlockAudio, userId],
  );

  const dispatchAction = useCallback(
    async (wsPayload: Record<string, unknown>, httpPath: string, httpBody: Record<string, unknown>, dbPayload: Record<string, unknown>) => {
      if (!roomId) return;
      if (sendSocket(wsPayload)) return;
      if (!dbFallbackModeRef.current) {
        const res = await callSpaceHttp(`${roomId}/${httpPath}`, httpBody);
        if (res.ok) return;
        if (res.status === 404) dbFallbackModeRef.current = true;
      }
      await postCompactDbSignal(roomId, dbPayload);
    },
    [roomId, sendSocket, postCompactDbSignal],
  );

  const toggleMic = useCallback(async () => {
    if (!roomId || !userId) return;
    unlockAudio();

    if (!canSpeak) {
      toast({
        title: "You are listening",
        description: "Tap Request Mic to ask a host to bring you on stage.",
      });
      return;
    }

    if (micEnabledRef.current) {
      stopLocalAudio();
      await dispatchAction(
        { action: "space_mic", roomId, muted: true },
        "mic",
        { muted: true },
        { kind: "mic", muted: true },
      );
      return;
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        toast({
          title: "Microphone unavailable",
          description: "Your browser does not allow microphone capture on this page.",
          variant: "destructive",
        });
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      localStreamRef.current = stream;

      const AudioCtx = getAudioContextCtor();
      if (!AudioCtx) throw new Error("Web Audio unavailable");
      const captureCtx = new AudioCtx();
      if (captureCtx.state === "suspended") await captureCtx.resume();
      captureCtxRef.current = captureCtx;

      const source = captureCtx.createMediaStreamSource(stream);
      const processor = captureCtx.createScriptProcessor(4096, 1, 1);
      const zeroGain = captureCtx.createGain();
      zeroGain.gain.value = 0;

      captureBufferRef.current = [];
      captureSampleCountRef.current = 0;

      processor.onaudioprocess = (event) => {
        if (!micEnabledRef.current) return;
        const input = event.inputBuffer.getChannelData(0);
        if (!input || input.length === 0) return;

        const copy = new Float32Array(input.length);
        copy.set(input);
        captureBufferRef.current.push(copy);
        captureSampleCountRef.current += copy.length;

        const chunkSeconds = socketReadyRef.current ? 0.25 : 0.85;
        const targetChunkSamples = Math.round(captureCtx.sampleRate * chunkSeconds);
        if (captureSampleCountRef.current < targetChunkSamples) return;

        const merged = new Float32Array(captureSampleCountRef.current);
        let offset = 0;
        for (const chunk of captureBufferRef.current) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        captureBufferRef.current = [];
        captureSampleCountRef.current = 0;

        const downsampled = downsampleToTargetRate(
          merged,
          captureCtx.sampleRate,
          SPACE_AUDIO_SAMPLE_RATE,
        );
        const { base64, level } = encodeMuLawBase64(downsampled);
        setMicLevel(level);
        audioSeqRef.current += 1;

        const ws = socketRef.current;
        if (
          ws &&
          ws.readyState === WebSocket.OPEN &&
          socketReadyRef.current &&
          ws.bufferedAmount < 64 * 1024
        ) {
          ws.send(
            JSON.stringify({
              action: "space_audio",
              roomId,
              seq: audioSeqRef.current,
              sampleRate: SPACE_AUDIO_SAMPLE_RATE,
              level,
              data: base64,
            }),
          );
        } else {
          pendingHttpAudioRef.current = {
            seq: audioSeqRef.current,
            sampleRate: SPACE_AUDIO_SAMPLE_RATE,
            level,
            data: base64,
          };
        }
      };

      source.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(captureCtx.destination);
      captureProcessorRef.current = processor;

      micEnabledRef.current = true;
      setMicEnabled(true);
      await dispatchAction(
        { action: "space_mic", roomId, muted: false },
        "mic",
        { muted: false },
        { kind: "mic", muted: false },
      );
    } catch {
      stopLocalAudio();
      toast({
        title: "Microphone permission denied",
        description: "Allow microphone access in your browser settings to speak.",
        variant: "destructive",
      });
    }
  }, [roomId, userId, canSpeak, unlockAudio, stopLocalAudio, dispatchAction, toast]);

  const toggleHand = useCallback(async () => {
    if (!roomId || !userId || canSpeak) return;
    unlockAudio();
    const nextRaised = !handRaised;
    setParticipants((prev) =>
      prev.map((p) => (p.user_id === userId ? { ...p, handRaised: nextRaised } : p)),
    );
    await dispatchAction(
      { action: "space_hand", roomId, raised: nextRaised },
      "hand",
      { raised: nextRaised },
      { kind: "hand", raised: nextRaised },
    );
    toast({
      title: nextRaised ? "Mic requested" : "Request cancelled",
      description: nextRaised ? "Hosts can now see and approve your request." : undefined,
    });
  }, [roomId, userId, canSpeak, handRaised, unlockAudio, dispatchAction, toast]);

  const promoteCoHost = useCallback(
    async (targetUserId: string) => {
      if (!roomId || !userId || !isHost) return;
      if (cohostCount >= 2) {
        toast({ title: "Co-Host limit reached", description: "A Space supports up to 2 Co-Hosts alongside the Host." });
        return;
      }
      setParticipants((prev) =>
        prev.map((p) =>
          p.user_id === targetUserId ? { ...p, role: "cohost", handRaised: false } : p,
        ),
      );
      await dispatchAction(
        { action: "space_role", roomId, targetUserId, role: "cohost" },
        "role",
        { targetUserId, role: "cohost" },
        { kind: "role", target: targetUserId, role: "cohost" },
      );
      toast({ title: "Added as Co-Host" });
    },
    [roomId, userId, isHost, cohostCount, dispatchAction, toast],
  );

  const demoteCoHost = useCallback(
    async (targetUserId: string) => {
      if (!roomId || !userId || !isHost) return;
      setParticipants((prev) =>
        prev.map((p) =>
          p.user_id === targetUserId ? { ...p, role: "speaker" } : p,
        ),
      );
      await dispatchAction(
        { action: "space_role", roomId, targetUserId, role: "speaker" },
        "role",
        { targetUserId, role: "speaker" },
        { kind: "role", target: targetUserId, role: "speaker" },
      );
      toast({ title: "Co-Host moved to Speaker" });
    },
    [roomId, userId, isHost, dispatchAction, toast],
  );

  const promoteSpeaker = useCallback(
    async (targetUserId: string) => {
      if (!roomId || !userId || !canModerate) return;
      setParticipants((prev) =>
        prev.map((p) =>
          p.user_id === targetUserId ? { ...p, role: "speaker", handRaised: false } : p,
        ),
      );
      await dispatchAction(
        { action: "space_role", roomId, targetUserId, role: "speaker" },
        "role",
        { targetUserId, role: "speaker" },
        { kind: "role", target: targetUserId, role: "speaker" },
      );
      toast({ title: "Speaker invited to stage" });
    },
    [roomId, userId, canModerate, dispatchAction, toast],
  );

  const demoteSpeaker = useCallback(
    async (targetUserId: string) => {
      if (!roomId || !userId || !canModerate) return;
      setParticipants((prev) =>
        prev.map((p) =>
          p.user_id === targetUserId ? { ...p, role: "listener", micLive: false } : p,
        ),
      );
      await dispatchAction(
        { action: "space_role", roomId, targetUserId, role: "listener" },
        "role",
        { targetUserId, role: "listener" },
        { kind: "role", target: targetUserId, role: "listener" },
      );
    },
    [roomId, userId, canModerate, dispatchAction],
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      if (!roomId || !userId) return;
      unlockAudio();
      reactionSeqRef.current += 1;
      setFloatingEmoji({ id: `local-${reactionSeqRef.current}`, emoji, who: userId });
      void dispatchAction(
        { action: "space_react", roomId, emoji },
        "react",
        { emoji },
        { kind: "react", emoji },
      );
    },
    [roomId, userId, unlockAudio, dispatchAction],
  );

  const leaveSpace = useCallback(async () => {
    const currentRoom = activeRoomRef.current;
    if (!currentRoom || !userId) {
      teardownSpace();
      return;
    }
    if (micEnabledRef.current) {
      sendSocket({ action: "space_mic", roomId: currentRoom.id, muted: true });
    }
    if (!sendSocket({ action: "space_leave", roomId: currentRoom.id })) {
      void callSpaceHttp(`${currentRoom.id}/leave`);
    }
    teardownSpace();
    await Promise.all([
      postCompactDbSignal(currentRoom.id, { kind: "leave" }),
      supabase
        .from("room_members")
        .delete()
        .eq("room_id", currentRoom.id)
        .eq("user_id", userId),
    ]);
    window.dispatchEvent(new Event("continua:rooms-changed"));
    toast({ title: "Left Live Space" });
  }, [userId, sendSocket, teardownSpace, postCompactDbSignal, toast]);

  const endSpace = useCallback(async () => {
    const currentRoom = activeRoomRef.current;
    if (!currentRoom || !userId) {
      teardownSpace();
      return;
    }
    // Fire all 4 termination paths simultaneously so every participant exits as fast as possible
    sendSocket({ action: "space_end", roomId: currentRoom.id });
    teardownSpace();
    window.dispatchEvent(new CustomEvent("continua:room-ended", { detail: { roomId: currentRoom.id } }));

    await Promise.all([
      callSpaceHttp(`${currentRoom.id}/end`),
      postCompactDbSignal(currentRoom.id, { kind: "end" }),
      supabase
        .from("rooms")
        .update({ is_live: false })
        .eq("id", currentRoom.id)
        .eq("creator_id", userId),
    ]);
    window.dispatchEvent(new Event("continua:rooms-changed"));
    toast({ title: "Live Space ended for everyone" });
  }, [userId, sendSocket, teardownSpace, postCompactDbSignal, toast]);

  const value = useMemo<LiveSpaceContextValue>(
    () => ({
      activeRoom,
      expanded,
      connected,
      participants,
      isHost,
      isCoHost,
      canModerate,
      canSpeak,
      cohostCount,
      handRaised,
      micEnabled,
      micLevel,
      remoteSpeakingIds,
      remoteAudioCount,
      audioBlocked,
      floatingEmoji,
      joinSpace,
      expandSpace: () => {
        unlockAudio();
        setExpanded(true);
      },
      minimizeSpace: () => setExpanded(false),
      toggleMic,
      toggleHand,
      promoteCoHost,
      demoteCoHost,
      promoteSpeaker,
      demoteSpeaker,
      sendReaction,
      unlockAudio,
      leaveSpace,
      endSpace,
    }),
    [
      activeRoom,
      expanded,
      connected,
      participants,
      isHost,
      isCoHost,
      canModerate,
      canSpeak,
      cohostCount,
      handRaised,
      micEnabled,
      micLevel,
      remoteSpeakingIds,
      remoteAudioCount,
      audioBlocked,
      floatingEmoji,
      joinSpace,
      unlockAudio,
      toggleMic,
      toggleHand,
      promoteCoHost,
      demoteCoHost,
      promoteSpeaker,
      demoteSpeaker,
      sendReaction,
      leaveSpace,
      endSpace,
    ],
  );

  return <LiveSpaceContext.Provider value={value}>{children}</LiveSpaceContext.Provider>;
}

export function useLiveSpace(): LiveSpaceContextValue {
  const ctx = useContext(LiveSpaceContext);
  if (!ctx) {
    throw new Error("useLiveSpace must be used inside LiveSpaceProvider");
  }
  return ctx;
}
