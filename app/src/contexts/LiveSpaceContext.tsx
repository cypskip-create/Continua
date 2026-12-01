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

export interface SpaceParticipant {
  id: string;
  room_id: string;
  user_id: string;
  role: "host" | "speaker" | "listener";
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
  canSpeak: boolean;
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
  promoteSpeaker: (targetUserId: string) => Promise<void>;
  demoteSpeaker: (targetUserId: string) => Promise<void>;
  sendReaction: (emoji: string) => void;
  unlockAudio: () => void;
  leaveSpace: () => Promise<void>;
  endSpace: () => Promise<void>;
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

  // Microphone capture refs
  const localStreamRef = useRef<MediaStream | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const captureProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const captureBufferRef = useRef<Float32Array[]>([]);
  const captureSampleCountRef = useRef(0);
  const audioSeqRef = useRef(0);
  const micEnabledRef = useRef(false);

  // Remote audio playback refs (single persistent AudioContext unlocked on user gesture)
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const playbackCursorRef = useRef<Map<string, number>>(new Map());
  const speakingTimersRef = useRef<Map<string, number>>(new Map());
  const reactionSeqRef = useRef(0);

  const roomId = activeRoom?.id ?? null;
  const isHost = Boolean(activeRoom && userId && activeRoom.creator_id === userId);
  const selfParticipant = participants.find((p) => p.user_id === userId);
  const canSpeak = isHost || selfParticipant?.role === "speaker";
  const handRaised = Boolean(!canSpeak && selfParticipant?.handRaised);
  const remoteAudioCount = useMemo(
    () =>
      participants.filter(
        (p) => p.user_id !== userId && (p.role === "host" || p.role === "speaker") && p.micLive,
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

  const stopLocalAudio = useCallback(() => {
    micEnabledRef.current = false;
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
    setConnected(false);
  }, []);

  const teardownSpace = useCallback(() => {
    activeRoomRef.current = null;
    stopLocalAudio();
    stopRemotePlayback();
    closeSpaceSocket();
    setParticipants([]);
    setFloatingEmoji(null);
    setActiveRoom(null);
    setExpanded(false);
  }, [stopLocalAudio, stopRemotePlayback, closeSpaceSocket]);

  // Synchronously create & unlock a persistent Web Audio playback context on user gesture (critical for iPhone Safari!)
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
      // Play a 1-sample silent buffer synchronously to permanently unlock iOS Safari Web Audio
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
        if (ctx.state !== "running") {
          setAudioBlocked(true);
          return;
        }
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
        if (startAt < now + 0.015 || startAt > now + 0.75) {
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
          }, 600);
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

  // Persistent WebSocket lifecycle for the active Live Audio Space (runs even while minimized!)
  useEffect(() => {
    if (!roomId || !userId || !activeRoom) return;
    activeRoomRef.current = activeRoom;
    let cancelled = false;

    const connectSpace = async () => {
      if (cancelled || activeRoomRef.current?.id !== roomId) return;
      closeSpaceSocket();

      const sessionRes = await supabase.auth.getSession();
      const token = sessionRes?.data?.session?.access_token;
      if (!token || cancelled || activeRoomRef.current?.id !== roomId) return;

      const ws = new WebSocket(spaceSocketUrl());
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
          reconnectAttemptRef.current = 0;
          setConnected(true);
          ws.send(JSON.stringify({ action: "space_join", roomId }));
          // If speaker reconnected while unmuted, re-assert mic live immediately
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
          const nextParticipants = msg.participants as SpaceParticipant[];
          setParticipants(nextParticipants);
          const selfNow = nextParticipants.find((p) => p.user_id === userId);
          const stillAllowedToSpeak =
            userId === activeRoom.creator_id || selfNow?.role === "speaker";
          if (!stillAllowedToSpeak && micEnabledRef.current) {
            stopLocalAudio();
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ action: "space_mic", roomId, muted: true }));
            }
          }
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

        if (msg.type === "space_hand_request" && msg.roomId === roomId) {
          const profile = msg.profile as SpaceProfile | undefined;
          const requester = profile?.full_name || "A listener";
          toast({
            title: `${requester} requested the mic`,
            description: "Tap Approve in Requests to speak to bring them on stage.",
          });
          return;
        }

        if (msg.type === "space_role_changed" && msg.roomId === roomId) {
          if (msg.role === "speaker") {
            toast({
              title: "You're on stage!",
              description: "Tap Unmute below to start speaking.",
            });
          } else if (msg.role === "listener") {
            stopLocalAudio();
            toast({
              title: "Moved to listeners",
              description: "The host moved you back to the audience.",
            });
          }
          return;
        }

        if (msg.type === "space_react" && msg.roomId === roomId && typeof msg.emoji === "string") {
          reactionSeqRef.current += 1;
          setFloatingEmoji({
            id: `ws-${reactionSeqRef.current}`,
            emoji: msg.emoji,
            who: typeof msg.from === "string" ? msg.from : "",
          });
          return;
        }

        if (msg.type === "space_ended" && msg.roomId === roomId) {
          teardownSpace();
          window.dispatchEvent(new CustomEvent("continua:room-ended", { detail: { roomId } }));
          window.dispatchEvent(new Event("continua:rooms-changed"));
          toast({
            title: "Live Space ended",
            description: "The host has ended this Live Audio Space.",
          });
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
        setConnected(false);
        if (heartbeatTimerRef.current != null) {
          window.clearInterval(heartbeatTimerRef.current);
          heartbeatTimerRef.current = null;
        }
        if (activeRoomRef.current?.id === roomId) {
          const delay = Math.min(5000, 400 * 2 ** Math.min(reconnectAttemptRef.current++, 4));
          reconnectTimerRef.current = window.setTimeout(() => {
            if (!cancelled && activeRoomRef.current?.id === roomId) {
              void connectSpace();
            }
          }, delay);
        }
      };
    };

    void connectSpace();

    // Low-frequency safety-net check (every 12s ONLY if socket isn't connected) so an ended Space never stays open
    const fallbackTimer = window.setInterval(async () => {
      if (cancelled || socketReadyRef.current || activeRoomRef.current?.id !== roomId) return;
      const { data } = await supabase
        .from("rooms")
        .select("id, is_live")
        .eq("id", roomId)
        .maybeSingle();
      if (!cancelled && data && (data as { is_live?: boolean }).is_live === false) {
        teardownSpace();
        window.dispatchEvent(new CustomEvent("continua:room-ended", { detail: { roomId } }));
        window.dispatchEvent(new Event("continua:rooms-changed"));
        toast({
          title: "Live Space ended",
          description: "The host has ended this Live Audio Space.",
        });
      }
    }, 12_000);

    return () => {
      cancelled = true;
      window.clearInterval(fallbackTimer);
      closeSpaceSocket();
    };
  }, [
    roomId,
    userId,
    activeRoom,
    closeSpaceSocket,
    playRemoteAudioChunk,
    stopLocalAudio,
    teardownSpace,
    toast,
  ]);

  const joinSpace = useCallback(
    async (room: Room) => {
      if (!userId) return;
      // Unlock Web Audio playback synchronously inside the user's tap gesture
      unlockAudio();

      // Already inside this exact Space? Just re-expand without interrupting audio!
      if (activeRoomRef.current?.id === room.id) {
        setExpanded(true);
        return;
      }

      // Switching from a different Space? Cleanly leave the previous one first.
      if (activeRoomRef.current) {
        const prevId = activeRoomRef.current.id;
        sendSocket({ action: "space_leave", roomId: prevId });
        teardownSpace();
      }

      // Optimistic initial participant entry until server space_state arrives (<100ms)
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

  const toggleMic = useCallback(async () => {
    if (!roomId || !userId) return;
    unlockAudio();

    if (!canSpeak) {
      toast({
        title: "You are listening",
        description: "Tap Request Mic to ask the host to bring you on stage.",
      });
      return;
    }

    if (micEnabledRef.current) {
      stopLocalAudio();
      sendSocket({ action: "space_mic", roomId, muted: true });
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
      if (!AudioCtx) {
        throw new Error("Web Audio unavailable");
      }
      const captureCtx = new AudioCtx();
      if (captureCtx.state === "suspended") {
        await captureCtx.resume();
      }
      captureCtxRef.current = captureCtx;

      const source = captureCtx.createMediaStreamSource(stream);
      // ScriptProcessorNode (4096 samples) is universally supported on iOS Safari, Android Chrome, and Desktop without blob: worklet CSP issues
      const processor = captureCtx.createScriptProcessor(4096, 1, 1);
      const zeroGain = captureCtx.createGain();
      zeroGain.gain.value = 0;

      captureBufferRef.current = [];
      captureSampleCountRef.current = 0;
      const targetChunkSamples = Math.round(captureCtx.sampleRate * 0.25); // ~250ms per voice frame

      processor.onaudioprocess = (event) => {
        if (!micEnabledRef.current) return;
        const input = event.inputBuffer.getChannelData(0);
        if (!input || input.length === 0) return;

        // Copy channel data because Web Audio reuses input buffers across callbacks
        const copy = new Float32Array(input.length);
        copy.set(input);
        captureBufferRef.current.push(copy);
        captureSampleCountRef.current += copy.length;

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

        // Send wideband voice frame over authenticated Space WebSocket
        const ws = socketRef.current;
        if (
          ws &&
          ws.readyState === WebSocket.OPEN &&
          socketReadyRef.current &&
          ws.bufferedAmount < 64 * 1024
        ) {
          audioSeqRef.current += 1;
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
        }
      };

      source.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(captureCtx.destination);
      captureProcessorRef.current = processor;

      micEnabledRef.current = true;
      setMicEnabled(true);
      sendSocket({ action: "space_mic", roomId, muted: false });
    } catch {
      stopLocalAudio();
      toast({
        title: "Microphone permission denied",
        description: "Allow microphone access in your browser settings to speak.",
        variant: "destructive",
      });
    }
  }, [roomId, userId, canSpeak, unlockAudio, stopLocalAudio, sendSocket, toast]);

  const toggleHand = useCallback(async () => {
    if (!roomId || !userId || canSpeak) return;
    unlockAudio();
    const nextRaised = !handRaised;
    sendSocket({ action: "space_hand", roomId, raised: nextRaised });
    setParticipants((prev) =>
      prev.map((p) => (p.user_id === userId ? { ...p, handRaised: nextRaised } : p)),
    );
    toast({
      title: nextRaised ? "Mic requested" : "Request cancelled",
      description: nextRaised ? "The host can now see and approve your request." : undefined,
    });
  }, [roomId, userId, canSpeak, handRaised, unlockAudio, sendSocket, toast]);

  const promoteSpeaker = useCallback(
    async (targetUserId: string) => {
      if (!roomId || !userId || !isHost) return;
      sendSocket({ action: "space_role", roomId, targetUserId, role: "speaker" });
      setParticipants((prev) =>
        prev.map((p) =>
          p.user_id === targetUserId ? { ...p, role: "speaker", handRaised: false } : p,
        ),
      );
      toast({ title: "Speaker invited to stage" });
    },
    [roomId, userId, isHost, sendSocket, toast],
  );

  const demoteSpeaker = useCallback(
    async (targetUserId: string) => {
      if (!roomId || !userId || !isHost) return;
      sendSocket({ action: "space_role", roomId, targetUserId, role: "listener" });
      setParticipants((prev) =>
        prev.map((p) =>
          p.user_id === targetUserId ? { ...p, role: "listener", micLive: false } : p,
        ),
      );
    },
    [roomId, userId, isHost, sendSocket],
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      if (!roomId || !userId) return;
      unlockAudio();
      reactionSeqRef.current += 1;
      setFloatingEmoji({ id: `local-${reactionSeqRef.current}`, emoji, who: userId });
      sendSocket({ action: "space_react", roomId, emoji });
    },
    [roomId, userId, unlockAudio, sendSocket],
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
    sendSocket({ action: "space_leave", roomId: currentRoom.id });
    teardownSpace();
    await supabase
      .from("room_members")
      .delete()
      .eq("room_id", currentRoom.id)
      .eq("user_id", userId);
    window.dispatchEvent(new Event("continua:rooms-changed"));
    toast({ title: "Left Live Space" });
  }, [userId, sendSocket, teardownSpace, toast]);

  const endSpace = useCallback(async () => {
    const currentRoom = activeRoomRef.current;
    if (!currentRoom || !userId) {
      teardownSpace();
      return;
    }
    // 1. Broadcast immediate space_end to all connected listeners via Space hub
    sendSocket({ action: "space_end", roomId: currentRoom.id });
    // 2. Also update Postgres rooms.is_live = false directly as defense-in-depth
    const { error } = await supabase
      .from("rooms")
      .update({ is_live: false })
      .eq("id", currentRoom.id)
      .eq("creator_id", userId);
    if (error) {
      toast({
        title: "Could not end Space",
        description: "Please check your connection and try again.",
        variant: "destructive",
      });
      return;
    }
    teardownSpace();
    window.dispatchEvent(new CustomEvent("continua:room-ended", { detail: { roomId: currentRoom.id } }));
    window.dispatchEvent(new Event("continua:rooms-changed"));
    toast({ title: "Live Space ended for everyone" });
  }, [userId, sendSocket, teardownSpace, toast]);

  const value = useMemo<LiveSpaceContextValue>(
    () => ({
      activeRoom,
      expanded,
      connected,
      participants,
      isHost,
      canSpeak,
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
      canSpeak,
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
