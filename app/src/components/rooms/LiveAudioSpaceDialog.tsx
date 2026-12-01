import { useState, useEffect, useRef, useCallback } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Mic,
  MicOff,
  Hand,
  Radio,
  Users,
  X,
  Volume2,
  PhoneOff,
  Check,
  UserMinus,
} from "lucide-react";
import { supabase } from "@/integrations/continua/browserClient";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { RollingNumber } from "@/components/shared/RollingNumber";
import { SPACE_SIGNAL_PREFIX } from "./RoomChatDialog";
import type { Room } from "@/hooks/useRooms";

interface MemberRow {
  id: string;
  room_id: string;
  user_id: string;
  role: string;
  joined_at: string;
}

interface ProfileRow {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  handle: string | null;
}

interface Participant extends MemberRow {
  profile?: ProfileRow;
}

interface SignalEnvelope {
  kind: "offer" | "answer" | "ice" | "react";
  from: string;
  to?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  emoji?: string;
}

interface RawRoomMessage {
  id: string;
  room_id: string;
  user_id: string;
  content: string;
  created_at: string;
}

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  room: Room | null;
  onLeave: (room: Room) => void;
  onEndSpace?: (room: Room) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

const QUICK_REACTIONS = ["👏", "🔥", "📈", "💡"] as const;

export function LiveAudioSpaceDialog({
  open,
  onOpenChange,
  room,
  onLeave,
  onEndSpace,
}: Props) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [micEnabled, setMicEnabled] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micStatus, setMicStatus] = useState<string>("Listening");
  const [floatingEmoji, setFloatingEmoji] = useState<{ id: string; emoji: string; who: string } | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<{ peerId: string; stream: MediaStream }[]>([]);

  const localStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const meterFrameRef = useRef<number | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const seenSignalsRef = useRef<Set<string>>(new Set());
  const mountedAtRef = useRef<string>("");
  const reactionSeqRef = useRef(0);

  const roomId = room?.id ?? null;
  const userId = user?.id ?? null;
  const isHost = Boolean(room && userId && room.creator_id === userId);

  const myRow = participants.find((p) => p.user_id === userId);
  const myRole = isHost ? "host" : myRow?.role ?? "listener";
  const canSpeak = myRole === "host" || myRole === "speaker";
  const handRaised = myRole === "requesting";

  const stopLocalAudio = useCallback(() => {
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
    for (const pc of peersRef.current.values()) {
      try {
        pc.close();
      } catch {
        /* ignore close errors */
      }
    }
    peersRef.current.clear();
    setRemoteStreams([]);
  }, []);

  const postSignal = useCallback(
    async (payload: SignalEnvelope) => {
      if (!roomId || !userId) return;
      try {
        await supabase.from("room_messages").insert({
          room_id: roomId,
          user_id: userId,
          content: SPACE_SIGNAL_PREFIX + JSON.stringify(payload),
        });
      } catch {
        /* best-effort signaling */
      }
    },
    [roomId, userId],
  );

  const ensurePeer = useCallback(
    (peerId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerId);
      if (existing && existing.connectionState !== "closed") return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peersRef.current.set(peerId, pc);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (!stream) return;
        setRemoteStreams((prev) => [
          ...prev.filter((item) => item.peerId !== peerId),
          { peerId, stream },
        ]);
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && userId) {
          void postSignal({
            kind: "ice",
            from: userId,
            to: peerId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          setRemoteStreams((prev) => prev.filter((item) => item.peerId !== peerId));
        }
      };

      return pc;
    },
    [postSignal, userId],
  );

  const loadParticipants = useCallback(async () => {
    if (!roomId) return;
    const { data } = await supabase
      .from("room_members")
      .select("*")
      .eq("room_id", roomId);
    const rows = (data ?? []) as MemberRow[];
    const ids = [...new Set(rows.map((r) => r.user_id))];
    const profileMap = new Map<string, ProfileRow>();
    if (ids.length > 0) {
      const { data: profs } = await supabase
        .from("profiles_public")
        .select("user_id, full_name, avatar_url, handle")
        .in("user_id", ids);
      ((profs ?? []) as ProfileRow[]).forEach((p) => profileMap.set(p.user_id, p));
    }
    setParticipants(rows.map((r) => ({ ...r, profile: profileMap.get(r.user_id) })));
  }, [roomId]);

  // Poll participants & WebRTC signaling envelopes while Space is open
  useEffect(() => {
    if (!open || !roomId || !userId) return;
    let active = true;
    mountedAtRef.current = new Date(Date.now() - 5000).toISOString();
    seenSignalsRef.current.clear();

    const syncSpace = async () => {
      await loadParticipants();
      if (!active) return;
      const { data } = await supabase
        .from("room_messages")
        .select("*")
        .eq("room_id", roomId)
        .order("created_at", { ascending: false })
        .limit(40);
      if (!active) return;
      const rows = ((data ?? []) as RawRoomMessage[]).reverse();
      for (const row of rows) {
        if (seenSignalsRef.current.has(row.id)) continue;
        seenSignalsRef.current.add(row.id);
        if (row.created_at < mountedAtRef.current) continue;
        if (!row.content.startsWith(SPACE_SIGNAL_PREFIX)) continue;

        let env: SignalEnvelope;
        try {
          env = JSON.parse(row.content.slice(SPACE_SIGNAL_PREFIX.length)) as SignalEnvelope;
        } catch {
          continue;
        }

        if (env.kind === "react" && env.emoji) {
          setFloatingEmoji({ id: row.id, emoji: env.emoji, who: row.user_id });
          continue;
        }
        if (env.from === userId) continue;
        if (env.to && env.to !== userId) continue;

        try {
          if (env.kind === "offer" && env.sdp) {
            const pc = ensurePeer(env.from);
            await pc.setRemoteDescription(new RTCSessionDescription(env.sdp));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            void postSignal({ kind: "answer", from: userId, to: env.from, sdp: answer });
          } else if (env.kind === "answer" && env.sdp) {
            const pc = peersRef.current.get(env.from);
            if (pc && pc.signalingState === "have-local-offer") {
              await pc.setRemoteDescription(new RTCSessionDescription(env.sdp));
            }
          } else if (env.kind === "ice" && env.candidate) {
            const pc = peersRef.current.get(env.from);
            if (pc && pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(env.candidate));
            }
          }
        } catch {
          /* ignore transient ICE / signaling mismatch */
        }
      }
    };

    void syncSpace();
    const id = window.setInterval(() => {
      if (active && document.visibilityState === "visible") void syncSpace();
    }, 3000);

    return () => {
      active = false;
      window.clearInterval(id);
      stopLocalAudio();
      closeAllPeers();
    };
  }, [open, roomId, userId, loadParticipants, ensurePeer, postSignal, stopLocalAudio, closeAllPeers]);

  // Broadcast WebRTC audio offer to other participants when speaker unmutes
  const broadcastAudioOffer = useCallback(async () => {
    if (!userId || !localStreamRef.current) return;
    const targets = participants
      .map((p) => p.user_id)
      .filter((id) => id !== userId)
      .slice(0, 8);
    for (const peerId of targets) {
      try {
        const pc = ensurePeer(peerId);
        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        await pc.setLocalDescription(offer);
        await postSignal({ kind: "offer", from: userId, to: peerId, sdp: offer });
      } catch {
        /* continue to remaining peers */
      }
    }
  }, [participants, userId, ensurePeer, postSignal]);

  const toggleMic = async () => {
    if (!canSpeak) {
      toast({
        title: "You are listening",
        description: "Raise your hand to request the microphone from the host.",
      });
      return;
    }

    if (micEnabled) {
      localStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
      setMicEnabled(false);
      setMicLevel(0);
      setMicStatus("Mic muted");
      return;
    }

    try {
      if (!localStreamRef.current) {
        if (!navigator.mediaDevices?.getUserMedia) {
          toast({
            title: "Microphone unavailable",
            description: "Your browser does not allow live microphone capture on this page.",
            variant: "destructive",
          });
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        localStreamRef.current = stream;

        // Live voice-level meter using Web Audio AnalyserNode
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

      setMicEnabled(true);
      setMicStatus("Mic live · Speaking");
      void broadcastAudioOffer();
    } catch {
      toast({
        title: "Microphone permission denied",
        description: "Allow microphone access in your browser to speak in this Space.",
        variant: "destructive",
      });
    }
  };

  const setParticipantRole = async (targetUserId: string, nextRole: "speaker" | "listener" | "requesting") => {
    if (!roomId) return;
    const { error } = await supabase
      .from("room_members")
      .update({ role: nextRole })
      .eq("room_id", roomId)
      .eq("user_id", targetUserId);
    if (error) {
      toast({ title: "Could not update speaker status", variant: "destructive" });
      return;
    }
    await loadParticipants();
  };

  const toggleHand = async () => {
    if (!userId || canSpeak) return;
    const next = handRaised ? "listener" : "requesting";
    await setParticipantRole(userId, next);
    toast({ title: next === "requesting" ? "Hand raised — waiting for host" : "Request cancelled" });
  };

  const sendReaction = (emoji: string) => {
    if (!userId) return;
    reactionSeqRef.current += 1;
    setFloatingEmoji({ id: `local-${reactionSeqRef.current}`, emoji, who: userId });
    void postSignal({ kind: "react", from: userId, emoji });
  };

  if (!room) return null;

  const speakers = participants.filter(
    (p) => p.role === "host" || p.role === "speaker" || p.user_id === room.creator_id,
  );
  const requests = participants.filter((p) => p.role === "requesting" && p.user_id !== room.creator_id);
  const listeners = participants.filter(
    (p) => p.role !== "host" && p.role !== "speaker" && p.role !== "requesting" && p.user_id !== room.creator_id,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className="max-w-lg p-0 h-[86dvh] flex flex-col rounded-2xl overflow-hidden gap-0">
        {/* Remote audio elements for live voice playback */}
        {remoteStreams.map((item) => (
          <RemoteAudioPlayer key={item.peerId} stream={item.stream} />
        ))}

        {/* Space Header */}
        <header className="px-4 py-3.5 border-b border-border/60 bg-background">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[0.625rem] font-bold uppercase tracking-wider text-primary">
                  <Radio className="h-3 w-3 animate-pulse" />
                  Live Space
                </span>
                <span className="inline-flex items-center gap-1 text-[0.6875rem] text-muted-foreground tabular-nums">
                  <Users className="h-3 w-3" />
                  <RollingNumber value={Math.max(participants.length, room.member_count)} /> listening
                </span>
              </div>
              <DialogTitle className="text-base font-bold leading-snug truncate">
                {room.name}
              </DialogTitle>
              {(room.topic || room.description) && (
                <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                  {room.topic || room.description}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Minimize Space"
              className="h-8 w-8 rounded-full shrink-0"
              onClick={() => onOpenChange(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Stage & Audience */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
          {/* Audio status pill */}
          <div className="flex items-center justify-between border-b border-border/50 pb-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Volume2 className={`h-3.5 w-3.5 ${micEnabled || remoteStreams.length > 0 ? "text-primary" : "text-muted-foreground"}`} />
              {micEnabled
                ? micStatus
                : remoteStreams.length > 0
                  ? `Connected to ${remoteStreams.length} live audio ${remoteStreams.length === 1 ? "feed" : "feeds"}`
                  : canSpeak
                    ? "On stage · Tap mic to speak"
                    : "Listening in Space"}
            </span>
            {floatingEmoji && (
              <span key={floatingEmoji.id} className="text-lg animate-bounce">
                {floatingEmoji.emoji}
              </span>
            )}
          </div>

          {/* Speakers Stage */}
          <section>
            <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground mb-3">
              Stage · {speakers.length}
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-4">
              {speakers.map((member) => {
                const isSelf = member.user_id === userId;
                const activeSpeaking = isSelf && micEnabled && micLevel > 12;
                const roleLabel = member.user_id === room.creator_id || member.role === "host" ? "Host" : "Speaker";
                const name = member.profile?.full_name || "Investor";
                return (
                  <div key={member.id} className="flex flex-col items-center text-center">
                    <div className="relative">
                      <Avatar
                        className={`h-14 w-14 transition-shadow ${
                          activeSpeaking
                            ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                            : "ring-1 ring-border"
                        }`}
                      >
                        <AvatarImage src={member.profile?.avatar_url || ""} className="object-cover" />
                        <AvatarFallback className="bg-primary/15 text-primary font-bold">
                          {name.slice(0, 1).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <span
                        className={`absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full ring-2 ring-background ${
                          isSelf && micEnabled ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {isSelf && micEnabled ? <Mic className="h-3 w-3" /> : <MicOff className="h-3 w-3" />}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs font-semibold truncate max-w-full">{isSelf ? "You" : name}</p>
                    <p className="text-[0.625rem] text-primary font-medium">{roleLabel}</p>
                    {isHost && !isSelf && (
                      <button
                        type="button"
                        onClick={() => void setParticipantRole(member.user_id, "listener")}
                        className="mt-1 inline-flex items-center gap-0.5 text-[0.6rem] text-muted-foreground hover:text-destructive"
                      >
                        <UserMinus className="h-2.5 w-2.5" /> Move off
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Speaker Requests (visible to everyone, approvable by Host) */}
          {requests.length > 0 && (
            <section className="border-t border-border/50 pt-4">
              <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-primary mb-3">
                Requests to speak · {requests.length}
              </p>
              <div className="divide-y divide-border/40">
                {requests.map((member) => {
                  const name = member.profile?.full_name || "Investor";
                  return (
                    <div key={member.id} className="flex items-center justify-between py-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar className="h-8 w-8">
                          <AvatarImage src={member.profile?.avatar_url || ""} />
                          <AvatarFallback className="text-xs bg-primary/10 text-primary">
                            {name.slice(0, 1).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{name}</p>
                          <p className="text-[0.625rem] text-primary">Hand raised</p>
                        </div>
                      </div>
                      {isHost && (
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 rounded-full px-3 text-[0.6875rem] bg-primary text-primary-foreground"
                          onClick={() => void setParticipantRole(member.user_id, "speaker")}
                        >
                          <Check className="h-3 w-3 mr-1" />
                          Invite to speak
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Audience / Listeners */}
          <section className="border-t border-border/50 pt-4">
            <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground mb-3">
              Listeners · {listeners.length}
            </p>
            {listeners.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Invite other investors to join and listen live.
              </p>
            ) : (
              <div className="grid grid-cols-4 gap-3">
                {listeners.map((member) => {
                  const name = member.profile?.full_name || "Investor";
                  return (
                    <div key={member.id} className="flex flex-col items-center text-center">
                      <Avatar className="h-11 w-11">
                        <AvatarImage src={member.profile?.avatar_url || ""} />
                        <AvatarFallback className="text-xs bg-muted text-foreground font-semibold">
                          {name.slice(0, 1).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <p className="mt-1 text-[0.6875rem] font-medium truncate max-w-full">
                        {member.user_id === userId ? "You" : name}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Bottom Space Controls Bar */}
        <footer className="border-t border-border/70 bg-background px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => sendReaction(emoji)}
                  className="h-8 w-8 rounded-full bg-muted/60 text-sm hover:bg-primary/15 transition-colors"
                  aria-label={`React ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {canSpeak ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void toggleMic()}
                  className={`h-9 rounded-full px-4 text-xs font-semibold ${
                    micEnabled
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground hover:bg-muted/80"
                  }`}
                >
                  {micEnabled ? <Mic className="h-3.5 w-3.5 mr-1.5" /> : <MicOff className="h-3.5 w-3.5 mr-1.5" />}
                  {micEnabled ? "Mic On" : "Unmute"}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant={handRaised ? "default" : "outline"}
                  onClick={() => void toggleHand()}
                  className="h-9 rounded-full px-3.5 text-xs font-semibold"
                >
                  <Hand className="h-3.5 w-3.5 mr-1.5" />
                  {handRaised ? "Requested" : "Request Mic"}
                </Button>
              )}

              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="h-9 rounded-full px-3.5 text-xs font-semibold"
                onClick={() => {
                  stopLocalAudio();
                  closeAllPeers();
                  if (isHost && onEndSpace) {
                    onEndSpace(room);
                  } else {
                    onLeave(room);
                  }
                  onOpenChange(false);
                }}
              >
                <PhoneOff className="h-3.5 w-3.5 mr-1" />
                {isHost ? "End" : "Leave"}
              </Button>
            </div>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

function RemoteAudioPlayer({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
    }
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline className="hidden" />;
}
