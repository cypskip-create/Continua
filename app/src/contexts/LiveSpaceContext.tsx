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

interface RawMemberRow {
  id: string;
  room_id: string;
  user_id: string;
  role: string;
  joined_at: string;
}

interface RawRoomMessage {
  id: string;
  room_id: string;
  user_id: string;
  content: string;
  created_at: string;
}

interface SignalEnvelope {
  kind: "join" | "leave" | "mic" | "hand" | "role" | "end" | "react" | "offer" | "answer" | "ice";
  from: string;
  to?: string;
  target?: string;
  role?: "speaker" | "listener";
  muted?: boolean;
  raised?: boolean;
  emoji?: string;
  session?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

interface RemoteAudioEntry {
  peerId: string;
  stream: MediaStream;
}

export interface LiveSpaceContextValue {
  activeRoom: Room | null;
  expanded: boolean;
  participants: SpaceParticipant[];
  isHost: boolean;
  canSpeak: boolean;
  handRaised: boolean;
  micEnabled: boolean;
  micLevel: number;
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

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ],
};

const LiveSpaceContext = createContext<LiveSpaceContextValue | null>(null);

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 1500): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener("icegatheringstatechange", onChange);
      resolve();
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === "complete") {
        window.clearTimeout(timer);
        pc.removeEventListener("icegatheringstatechange", onChange);
        resolve();
      }
    };
    pc.addEventListener("icegatheringstatechange", onChange);
  });
}

function createSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().slice(0, 12);
  }
  return `${Math.random().toString(36).slice(2, 10)}`;
}

export function LiveSpaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const userId = user?.id ?? null;

  const [activeRoom, setActiveRoom] = useState<Room | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [participants, setParticipants] = useState<SpaceParticipant[]>([]);
  const [micEnabled, setMicEnabled] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [remoteStreams, setRemoteStreams] = useState<RemoteAudioEntry[]>([]);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [floatingEmoji, setFloatingEmoji] = useState<{ id: string; emoji: string; who: string } | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const meterFrameRef = useRef<number | null>(null);
  const peersRef = useRef<Map<string, { pc: RTCPeerConnection; session: string }>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const processedRtcIdsRef = useRef<Set<string>>(new Set());
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const offeredPeersRef = useRef<Set<string>>(new Set());
  const joinedAtIsoRef = useRef<string>("");
  const micEnabledRef = useRef(false);
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const reactionSeqRef = useRef(0);
  const profileCacheRef = useRef<Map<string, SpaceProfile>>(new Map());

  const roomId = activeRoom?.id ?? null;
  const isHost = Boolean(activeRoom && userId && activeRoom.creator_id === userId);
  const selfParticipant = participants.find((p) => p.user_id === userId);
  const canSpeak = isHost || selfParticipant?.role === "speaker";
  const handRaised = Boolean(!canSpeak && selfParticipant?.handRaised);

  const stopLocalAudio = useCallback(() => {
    micEnabledRef.current = false;
    if (meterFrameRef.current != null) {
      cancelAnimationFrame(meterFrameRef.current);
      meterFrameRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setMicEnabled(false);
    setMicLevel(0);
  }, []);

  const closeAllPeers = useCallback(() => {
    for (const entry of peersRef.current.values()) {
      try {
        entry.pc.close();
      } catch {
        /* ignore close errors */
      }
    }
    peersRef.current.clear();
    pendingIceRef.current.clear();
    offeredPeersRef.current.clear();
    setRemoteStreams([]);
    setAudioBlocked(false);
  }, []);

  const teardownSpace = useCallback(() => {
    stopLocalAudio();
    closeAllPeers();
    processedRtcIdsRef.current.clear();
    seenReactionIdsRef.current.clear();
    setParticipants([]);
    setFloatingEmoji(null);
    setActiveRoom(null);
    setExpanded(false);
  }, [stopLocalAudio, closeAllPeers]);

  const postSignalToRoom = useCallback(
    async (targetRoomId: string, payload: SignalEnvelope) => {
      if (!userId) return;
      try {
        await supabase.from("room_messages").insert({
          room_id: targetRoomId,
          user_id: userId,
          content: SPACE_SIGNAL_PREFIX + JSON.stringify(payload),
        });
      } catch {
        /* best-effort signaling */
      }
    },
    [userId],
  );

  const flushPendingIce = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(peerId);
    if (!queued || queued.length === 0) return;
    pendingIceRef.current.delete(peerId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        /* ignore stale candidate */
      }
    }
  }, []);

  const createPeerConnection = useCallback(
    (targetRoomId: string, peerId: string, session: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerId);
      if (existing) {
        try {
          existing.pc.close();
        } catch {
          /* ignore */
        }
      }
      const pc = new RTCPeerConnection(RTC_CONFIG);
      peersRef.current.set(peerId, { pc, session });

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getAudioTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.ontrack = (event) => {
        const stream = event.streams[0] ?? new MediaStream([event.track]);
        setRemoteStreams((prev) => [
          ...prev.filter((item) => item.peerId !== peerId),
          { peerId, stream },
        ]);
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && userId) {
          void postSignalToRoom(targetRoomId, {
            kind: "ice",
            from: userId,
            to: peerId,
            session,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          offeredPeersRef.current.delete(peerId);
          setRemoteStreams((prev) => prev.filter((item) => item.peerId !== peerId));
        }
      };

      return pc;
    },
    [postSignalToRoom, userId],
  );

  const sendOfferToPeer = useCallback(
    async (targetRoomId: string, peerId: string) => {
      if (!userId || !localStreamRef.current || !micEnabledRef.current) return;
      if (peerId === userId) return;
      const session = createSessionId();
      offeredPeersRef.current.add(peerId);
      try {
        const pc = createPeerConnection(targetRoomId, peerId, session);
        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        await pc.setLocalDescription(offer);
        await waitForIceGathering(pc, 1500);
        if (pc.localDescription) {
          await postSignalToRoom(targetRoomId, {
            kind: "offer",
            from: userId,
            to: peerId,
            session,
            sdp: pc.localDescription.toJSON(),
          });
        }
      } catch {
        offeredPeersRef.current.delete(peerId);
      }
    },
    [createPeerConnection, postSignalToRoom, userId],
  );

  const unlockAudio = useCallback(() => {
    // Resume Web Audio & explicitly call .play() on every mounted remote <audio>
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === "suspended") void ctx.resume().catch(() => {});
        void ctx.close().catch(() => {});
      }
    } catch {
      /* optional unlock */
    }
    let stillBlocked = false;
    for (const el of audioElsRef.current.values()) {
      el.muted = false;
      el.volume = 1;
      const playPromise = el.play();
      if (playPromise) {
        playPromise
          .then(() => setAudioBlocked(false))
          .catch(() => {
            stillBlocked = true;
            setAudioBlocked(true);
          });
      }
    }
    if (!stillBlocked) setAudioBlocked(false);
  }, []);

  const joinSpace = useCallback(
    async (room: Room) => {
      if (!userId) return;
      unlockAudio();
      // If already in this same Space, simply expand it without resetting audio!
      if (activeRoom?.id === room.id) {
        setExpanded(true);
        return;
      }
      // If switching from another Space, cleanly tear down the previous one first
      if (activeRoom) {
        await supabase
          .from("room_members")
          .delete()
          .eq("room_id", activeRoom.id)
          .eq("user_id", userId);
        teardownSpace();
      }
      const role = room.creator_id === userId ? "host" : "listener";
      await supabase
        .from("room_members")
        .upsert(
          { room_id: room.id, user_id: userId, role },
          { onConflict: "room_id,user_id", ignoreDuplicates: true },
        );
      joinedAtIsoRef.current = new Date(Date.now() - 4000).toISOString();
      processedRtcIdsRef.current.clear();
      seenReactionIdsRef.current.clear();
      offeredPeersRef.current.clear();
      setActiveRoom({ ...room, is_member: true });
      setExpanded(true);
      await postSignalToRoom(room.id, { kind: "join", from: userId });
    },
    [activeRoom, postSignalToRoom, teardownSpace, unlockAudio, userId],
  );

  // Tear down space automatically when the user signs out
  useEffect(() => {
    const onCleared = () => teardownSpace();
    window.addEventListener("continua:session-cleared", onCleared);
    return () => window.removeEventListener("continua:session-cleared", onCleared);
  }, [teardownSpace]);

  // Core polling & deterministic event replay loop (runs even while minimized!)
  useEffect(() => {
    if (!roomId || !userId || !activeRoom) return;
    let active = true;
    const creatorId = activeRoom.creator_id;

    const syncSpace = async () => {
      const [roomRes, memberRes, msgRes] = await Promise.all([
        supabase.from("rooms").select("id, is_live").eq("id", roomId).maybeSingle(),
        supabase.from("room_members").select("*").eq("room_id", roomId),
        supabase
          .from("room_messages")
          .select("*")
          .eq("room_id", roomId)
          .order("created_at", { ascending: false })
          .limit(100),
      ]);
      if (!active) return;

      const roomStatus = roomRes.data as { id: string; is_live: boolean } | null;
      const rawMessages = ((msgRes.data ?? []) as RawRoomMessage[]).reverse();

      // Replay deterministic Space state from verified room_messages signals
      const roleMap = new Map<string, "host" | "speaker" | "listener">();
      roleMap.set(creatorId, "host");
      const handSet = new Set<string>();
      const micLiveSet = new Set<string>();
      let endedByHost = false;

      const rtcEvents: { row: RawRoomMessage; env: SignalEnvelope }[] = [];

      for (const row of rawMessages) {
        if (typeof row.content !== "string" || !row.content.startsWith(SPACE_SIGNAL_PREFIX)) {
          continue;
        }
        let env: SignalEnvelope;
        try {
          env = JSON.parse(row.content.slice(SPACE_SIGNAL_PREFIX.length)) as SignalEnvelope;
        } catch {
          continue;
        }

        const actor = row.user_id;
        if (env.kind === "end" && actor === creatorId) {
          endedByHost = true;
        } else if (env.kind === "role" && actor === creatorId && env.target && env.role) {
          if (env.target !== creatorId) {
            roleMap.set(env.target, env.role);
            if (env.role === "speaker") {
              handSet.delete(env.target);
            } else {
              micLiveSet.delete(env.target);
            }
          }
        } else if (env.kind === "hand") {
          if (env.raised) handSet.add(actor);
          else handSet.delete(actor);
        } else if (env.kind === "mic") {
          if (env.muted === false) micLiveSet.add(actor);
          else micLiveSet.delete(actor);
        } else if (env.kind === "leave") {
          handSet.delete(actor);
          micLiveSet.delete(actor);
        } else if (env.kind === "react" && env.emoji) {
          if (row.created_at >= joinedAtIsoRef.current && !seenReactionIdsRef.current.has(row.id)) {
            seenReactionIdsRef.current.add(row.id);
            setFloatingEmoji({ id: row.id, emoji: env.emoji, who: actor });
          }
        } else if (
          ["join", "offer", "answer", "ice"].includes(env.kind) &&
          row.created_at >= joinedAtIsoRef.current &&
          !processedRtcIdsRef.current.has(row.id)
        ) {
          processedRtcIdsRef.current.add(row.id);
          rtcEvents.push({ row, env });
        }
      }

      // If host ended this Space (via DB flag OR host "end" signal), exit immediately for everyone!
      if ((roomStatus && roomStatus.is_live === false) || endedByHost) {
        teardownSpace();
        window.dispatchEvent(new Event("continua:rooms-changed"));
        toast({
          title: "Live Space ended",
          description: "The host has ended this Live Audio Space.",
        });
        return;
      }

      // Hydrate participants from room_members + profiles_public
      const memberRows = (memberRes.data ?? []) as RawMemberRow[];
      const allIds = [...new Set([...memberRows.map((m) => m.user_id), creatorId])];
      const missingProfiles = allIds.filter((id) => !profileCacheRef.current.has(id));
      if (missingProfiles.length > 0) {
        const { data: profs } = await supabase
          .from("profiles_public")
          .select("user_id, full_name, avatar_url, handle")
          .in("user_id", missingProfiles);
        ((profs ?? []) as SpaceProfile[]).forEach((p) => profileCacheRef.current.set(p.user_id, p));
      }
      if (!active) return;

      const memberByUser = new Map<string, RawMemberRow>(memberRows.map((m) => [m.user_id, m]));
      const hydrated: SpaceParticipant[] = memberRows.map((m) => {
        const derivedRole: "host" | "speaker" | "listener" =
          m.user_id === creatorId
            ? "host"
            : roleMap.get(m.user_id) ?? (m.role === "speaker" ? "speaker" : "listener");
        return {
          id: m.id,
          room_id: m.room_id,
          user_id: m.user_id,
          role: derivedRole,
          handRaised: derivedRole === "listener" && handSet.has(m.user_id),
          micLive: (derivedRole === "host" || derivedRole === "speaker") && micLiveSet.has(m.user_id),
          profile: profileCacheRef.current.get(m.user_id),
        };
      });
      setParticipants(hydrated);

      // If the host moved us off stage while our mic was live, stop local audio cleanly
      const selfNow = hydrated.find((p) => p.user_id === userId);
      const stillAllowedToSpeak = userId === creatorId || selfNow?.role === "speaker";
      if (!stillAllowedToSpeak && micEnabledRef.current) {
        stopLocalAudio();
        closeAllPeers();
        void postSignalToRoom(roomId, { kind: "mic", from: userId, muted: true });
      }

      // Process new WebRTC signaling frames
      for (const { row, env } of rtcEvents) {
        const fromId = row.user_id;
        if (fromId === userId) continue;

        if (env.kind === "join") {
          // A new listener entered -> if we are an unmuted speaker, immediately offer audio!
          if (micEnabledRef.current && localStreamRef.current) {
            void sendOfferToPeer(roomId, fromId);
          }
          continue;
        }

        if (env.to && env.to !== userId) continue;

        try {
          if (env.kind === "offer" && env.sdp && env.session) {
            const pc = createPeerConnection(roomId, fromId, env.session);
            await pc.setRemoteDescription(new RTCSessionDescription(env.sdp));
            await flushPendingIce(fromId, pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await waitForIceGathering(pc, 1500);
            if (pc.localDescription) {
              await postSignalToRoom(roomId, {
                kind: "answer",
                from: userId,
                to: fromId,
                session: env.session,
                sdp: pc.localDescription.toJSON(),
              });
            }
          } else if (env.kind === "answer" && env.sdp && env.session) {
            const peer = peersRef.current.get(fromId);
            if (peer && peer.session === env.session && peer.pc.signalingState === "have-local-offer") {
              await peer.pc.setRemoteDescription(new RTCSessionDescription(env.sdp));
              await flushPendingIce(fromId, peer.pc);
            }
          } else if (env.kind === "ice" && env.candidate) {
            const peer = peersRef.current.get(fromId);
            if (peer && (!env.session || peer.session === env.session) && peer.pc.remoteDescription) {
              await peer.pc.addIceCandidate(new RTCIceCandidate(env.candidate));
            } else {
              const queue = pendingIceRef.current.get(fromId) ?? [];
              queue.push(env.candidate);
              pendingIceRef.current.set(fromId, queue.slice(-25));
            }
          }
        } catch {
          /* ignore transient signaling mismatch */
        }
      }

      // If we are currently speaking/unmuted, ensure every current member has an audio offer
      if (micEnabledRef.current && localStreamRef.current) {
        for (const memberId of memberByUser.keys()) {
          if (memberId !== userId && !offeredPeersRef.current.has(memberId)) {
            void sendOfferToPeer(roomId, memberId);
          }
        }
      }
    };

    void syncSpace();
    const intervalId = window.setInterval(() => {
      if (active) void syncSpace();
    }, 1500);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [
    roomId,
    userId,
    activeRoom,
    teardownSpace,
    toast,
    sendOfferToPeer,
    createPeerConnection,
    flushPendingIce,
    postSignalToRoom,
    stopLocalAudio,
    closeAllPeers,
  ]);

  const toggleMic = useCallback(async () => {
    if (!roomId || !userId) return;
    if (!canSpeak) {
      toast({
        title: "You are listening",
        description: "Tap Request Mic to ask the host to bring you on stage.",
      });
      return;
    }

    if (micEnabledRef.current) {
      localStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
      micEnabledRef.current = false;
      setMicEnabled(false);
      setMicLevel(0);
      await postSignalToRoom(roomId, { kind: "mic", from: userId, muted: true });
      return;
    }

    try {
      if (!localStreamRef.current) {
        if (!navigator.mediaDevices?.getUserMedia) {
          toast({
            title: "Microphone unavailable",
            description: "Your browser does not allow microphone capture on this page.",
            variant: "destructive",
          });
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        localStreamRef.current = stream;

        const ctx = new AudioContext();
        audioContextRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const samples = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(samples);
          const avg = samples.reduce((s, v) => s + v, 0) / samples.length;
          setMicLevel(Math.min(100, Math.round(avg * 1.6)));
          meterFrameRef.current = requestAnimationFrame(tick);
        };
        meterFrameRef.current = requestAnimationFrame(tick);
      } else {
        localStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = true;
        });
      }

      micEnabledRef.current = true;
      setMicEnabled(true);
      await postSignalToRoom(roomId, { kind: "mic", from: userId, muted: false });

      // Offer audio stream to every participant currently in the Space
      offeredPeersRef.current.clear();
      const peerIds = participants.map((p) => p.user_id).filter((id) => id !== userId);
      for (const peerId of peerIds) {
        void sendOfferToPeer(roomId, peerId);
      }
    } catch {
      toast({
        title: "Microphone permission denied",
        description: "Allow microphone access in your browser settings to speak.",
        variant: "destructive",
      });
    }
  }, [roomId, userId, canSpeak, toast, postSignalToRoom, participants, sendOfferToPeer]);

  const toggleHand = useCallback(async () => {
    if (!roomId || !userId || canSpeak) return;
    const nextRaised = !handRaised;
    await postSignalToRoom(roomId, { kind: "hand", from: userId, raised: nextRaised });
    setParticipants((prev) =>
      prev.map((p) => (p.user_id === userId ? { ...p, handRaised: nextRaised } : p)),
    );
    toast({
      title: nextRaised ? "Mic requested" : "Request cancelled",
      description: nextRaised ? "The host will see your request on stage." : undefined,
    });
  }, [roomId, userId, canSpeak, handRaised, postSignalToRoom, toast]);

  const promoteSpeaker = useCallback(
    async (targetUserId: string) => {
      if (!roomId || !userId || !isHost) return;
      await postSignalToRoom(roomId, {
        kind: "role",
        from: userId,
        target: targetUserId,
        role: "speaker",
      });
      setParticipants((prev) =>
        prev.map((p) =>
          p.user_id === targetUserId ? { ...p, role: "speaker", handRaised: false } : p,
        ),
      );
      toast({ title: "Speaker invited to stage" });
    },
    [roomId, userId, isHost, postSignalToRoom, toast],
  );

  const demoteSpeaker = useCallback(
    async (targetUserId: string) => {
      if (!roomId || !userId || !isHost) return;
      await postSignalToRoom(roomId, {
        kind: "role",
        from: userId,
        target: targetUserId,
        role: "listener",
      });
      setParticipants((prev) =>
        prev.map((p) =>
          p.user_id === targetUserId ? { ...p, role: "listener", micLive: false } : p,
        ),
      );
    },
    [roomId, userId, isHost, postSignalToRoom],
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      if (!roomId || !userId) return;
      reactionSeqRef.current += 1;
      setFloatingEmoji({ id: `local-${reactionSeqRef.current}`, emoji, who: userId });
      void postSignalToRoom(roomId, { kind: "react", from: userId, emoji });
    },
    [roomId, userId, postSignalToRoom],
  );

  const leaveSpace = useCallback(async () => {
    const currentRoom = activeRoom;
    if (!currentRoom || !userId) {
      teardownSpace();
      return;
    }
    if (micEnabledRef.current) {
      await postSignalToRoom(currentRoom.id, { kind: "mic", from: userId, muted: true });
    }
    await postSignalToRoom(currentRoom.id, { kind: "leave", from: userId });
    await supabase
      .from("room_members")
      .delete()
      .eq("room_id", currentRoom.id)
      .eq("user_id", userId);
    teardownSpace();
    window.dispatchEvent(new Event("continua:rooms-changed"));
    toast({ title: "Left Live Space" });
  }, [activeRoom, userId, postSignalToRoom, teardownSpace, toast]);

  const endSpace = useCallback(async () => {
    const currentRoom = activeRoom;
    if (!currentRoom || !userId) {
      teardownSpace();
      return;
    }
    // 1. Broadcast host "end" signal so every listener disconnects within ~1.5s
    await postSignalToRoom(currentRoom.id, { kind: "end", from: userId });
    // 2. Mark room no longer live in DB
    await supabase
      .from("rooms")
      .update({ is_live: false })
      .eq("id", currentRoom.id)
      .eq("creator_id", userId);
    teardownSpace();
    window.dispatchEvent(new Event("continua:rooms-changed"));
    toast({ title: "Live Space ended for everyone" });
  }, [activeRoom, userId, postSignalToRoom, teardownSpace, toast]);

  const registerAudioElement = useCallback(
    (peerId: string, el: HTMLAudioElement | null, stream: MediaStream) => {
      if (!el) {
        audioElsRef.current.delete(peerId);
        return;
      }
      audioElsRef.current.set(peerId, el);
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.muted = false;
      el.volume = 1;
      const playPromise = el.play();
      if (playPromise) {
        playPromise
          .then(() => setAudioBlocked(false))
          .catch(() => setAudioBlocked(true));
      }
    },
    [],
  );

  const value = useMemo<LiveSpaceContextValue>(
    () => ({
      activeRoom,
      expanded,
      participants,
      isHost,
      canSpeak,
      handRaised,
      micEnabled,
      micLevel,
      remoteAudioCount: remoteStreams.length,
      audioBlocked,
      floatingEmoji,
      joinSpace,
      expandSpace: () => setExpanded(true),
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
      participants,
      isHost,
      canSpeak,
      handRaised,
      micEnabled,
      micLevel,
      remoteStreams.length,
      audioBlocked,
      floatingEmoji,
      joinSpace,
      toggleMic,
      toggleHand,
      promoteSpeaker,
      demoteSpeaker,
      sendReaction,
      unlockAudio,
      leaveSpace,
      endSpace,
    ],
  );

  return (
    <LiveSpaceContext.Provider value={value}>
      {children}
      {/* Persistent audio elements stay mounted across route navigation & minimization */}
      <div className="sr-only" aria-hidden="true">
        {remoteStreams.map((entry) => (
          <audio
            key={entry.peerId}
            autoPlay
            playsInline
            ref={(el) => registerAudioElement(entry.peerId, el, entry.stream)}
          />
        ))}
      </div>
    </LiveSpaceContext.Provider>
  );
}

export function useLiveSpace(): LiveSpaceContextValue {
  const ctx = useContext(LiveSpaceContext);
  if (!ctx) {
    throw new Error("useLiveSpace must be used inside LiveSpaceProvider");
  }
  return ctx;
}
