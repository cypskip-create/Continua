import { useRef, useState } from "react";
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
  ChevronUp,
  Crown,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { RollingNumber } from "@/components/shared/RollingNumber";
import { useLiveSpace } from "@/contexts/LiveSpaceContext";

const QUICK_REACTIONS = ["👏", "🔥", "📈", "💡"] as const;

/**
 * Mounted once at app root inside <LiveSpaceProvider>.
 * - Dragging the top handle bar up (or tapping it) expands to 100% edge-to-edge
 *   full screen using DialogContent's `fullScreen` mode; dragging down restores
 *   sheet height or minimizes into the floating purple dock.
 * - Supports X-Spaces-style Co-Hosts (Primary Host + up to 2 Co-Hosts).
 * - Only tapping Leave (co-hosts/speakers/listeners) or End (primary host) exits.
 */
export function LiveSpaceHost() {
  const { user } = useAuth();
  const [fullScreen, setFullScreen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef(0);
  const dragDeltaYRef = useRef(0);
  const {
    activeRoom,
    expanded,
    connected,
    participants,
    isHost,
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
    expandSpace,
    minimizeSpace,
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
  } = useLiveSpace();

  if (!activeRoom) return null;

  const userId = user?.id ?? null;
  const stageMembers = participants.filter(
    (p) => p.role === "host" || p.role === "cohost" || p.role === "speaker",
  );
  const requests = participants.filter((p) => p.role === "listener" && p.handRaised);
  const listeners = participants.filter((p) => p.role === "listener" && !p.handRaised);
  const liveSpeakers = stageMembers.filter((p) => (p.user_id === userId ? micEnabled : p.micLive));

  const miniSubtitle = micEnabled
    ? "Your mic is live"
    : liveSpeakers.length > 0
      ? `${liveSpeakers[0].profile?.full_name || "Host"} is speaking`
      : `${Math.max(participants.length, activeRoom.member_count)} in Space · Listening`;

  const beginDrag = (clientY: number) => {
    dragStartYRef.current = clientY;
    dragStartTimeRef.current = performance.now();
    dragDeltaYRef.current = 0;
    setDragging(true);
    setDragOffsetY(0);
  };

  const moveDrag = (clientY: number) => {
    if (dragStartYRef.current == null) return;
    const rawDelta = clientY - dragStartYRef.current;
    dragDeltaYRef.current = rawDelta;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    if (fullScreen) {
      setDragOffsetY(Math.max(0, Math.min(rawDelta, vh * 0.6)));
    } else {
      const maxExpand = Math.round(vh * 0.18);
      setDragOffsetY(Math.max(-maxExpand, Math.min(rawDelta, vh * 0.5)));
    }
  };

  const finishDrag = (cancelled = false) => {
    if (dragStartYRef.current == null) return;
    const delta = dragDeltaYRef.current;
    const elapsed = Math.max(16, performance.now() - dragStartTimeRef.current);
    const velocity = delta / elapsed;
    dragStartYRef.current = null;
    dragDeltaYRef.current = 0;
    setDragging(false);
    setDragOffsetY(0);
    if (cancelled) return;
    if (!fullScreen && (delta < -64 || (delta < -24 && velocity < -0.45))) {
      setFullScreen(true);
    } else if (fullScreen && (delta > 72 || (delta > 28 && velocity > 0.45))) {
      setFullScreen(false);
    } else if (!fullScreen && (delta > 110 || (delta > 48 && velocity > 0.65))) {
      minimizeSpace();
    }
  };

  const sheetStyle: React.CSSProperties = {
    ...(fullScreen
      ? {
          paddingTop: "env(safe-area-inset-top, 0px)",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
        }
      : {}),
    ...(dragOffsetY < 0 && !fullScreen
      ? { height: `calc(82dvh + ${Math.abs(dragOffsetY)}px)` }
      : {}),
    ...(dragOffsetY > 0
      ? {
          transform: fullScreen
            ? `translate3d(0, ${dragOffsetY}px, 0)`
            : `translate3d(-50%, ${dragOffsetY}px, 0)`,
        }
      : {}),
    transition: dragging
      ? "none"
      : "height 260ms cubic-bezier(0.22, 1, 0.36, 1), transform 260ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 220ms ease",
    willChange: dragging ? "height, transform" : undefined,
  };

  return (
    <>
      {/* Minimized floating Live Space dock (persists across all pages!) */}
      {!expanded && (
        <div
          role="region"
          aria-label="Minimized Live Audio Space"
          className="fixed left-3 right-3 bottom-[4.75rem] z-40 mx-auto max-w-lg rounded-2xl bg-primary text-primary-foreground border border-border/30 px-3 py-2.5 flex items-center gap-2.5"
        >
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              expandSpace();
            }}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15">
              <Radio className="h-4 w-4 animate-pulse" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold truncate leading-tight">{activeRoom.name}</p>
              <p className="text-[0.6875rem] opacity-85 truncate mt-0.5">{miniSubtitle}</p>
            </div>
          </button>

          {audioBlocked && (
            <button
              type="button"
              onClick={unlockAudio}
              className="shrink-0 rounded-full bg-primary-foreground px-2.5 py-1 text-[0.6875rem] font-bold text-primary"
            >
              Tap to hear
            </button>
          )}

          {canSpeak && (
            <button
              type="button"
              aria-label={micEnabled ? "Mute microphone" : "Unmute microphone"}
              onClick={() => void toggleMic()}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                micEnabled
                  ? "bg-primary-foreground text-primary"
                  : "bg-primary-foreground/15 text-primary-foreground"
              }`}
            >
              {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
            </button>
          )}

          <button
            type="button"
            aria-label="Expand Space"
            onClick={expandSpace}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15 text-primary-foreground"
          >
            <ChevronUp className="h-4 w-4" />
          </button>

          <button
            type="button"
            aria-label={isHost ? "End Space" : "Leave Space"}
            onClick={() => void (isHost ? endSpace() : leaveSpace())}
            className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-full bg-destructive px-2.5 text-[0.6875rem] font-semibold text-destructive-foreground"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            <span>{isHost ? "End" : "Leave"}</span>
          </button>
        </div>
      )}

      {/* Expanded Live Audio Space Stage Dialog — supports true 100% edge-to-edge fullScreen */}
      <Dialog
        open={expanded}
        onOpenChange={(open) => {
          if (!open) {
            setFullScreen(false);
            setDragging(false);
            setDragOffsetY(0);
            minimizeSpace();
          }
        }}
      >
        <DialogContent
          hideClose
          fullScreen={fullScreen}
          style={sheetStyle}
          className={`p-0 flex flex-col overflow-hidden gap-0 shadow-none ${
            fullScreen
              ? "inset-0 w-screen max-w-none h-[100dvh] max-h-[100dvh] rounded-none border-0"
              : "max-w-lg h-[82dvh] rounded-2xl border border-border"
          }`}
        >
          {/* Smooth Draggable Sheet Handle Bar */}
          <div
            aria-label={fullScreen ? "Drag down to restore sheet" : "Drag up to expand full screen"}
            title={fullScreen ? "Drag down to restore sheet" : "Drag up to expand full screen"}
            onPointerDown={(e) => {
              if (e.button !== 0 && e.pointerType === "mouse") return;
              beginDrag(e.clientY);
              e.currentTarget.setPointerCapture?.(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (dragStartYRef.current == null) return;
              moveDrag(e.clientY);
            }}
            onPointerUp={() => finishDrag(false)}
            onPointerCancel={() => finishDrag(true)}
            onDoubleClick={() => setFullScreen((prev) => !prev)}
            className="flex flex-col items-center justify-center pt-3 pb-2 bg-background cursor-grab active:cursor-grabbing touch-none select-none shrink-0"
          >
            <span className="h-1.5 w-11 rounded-full bg-muted-foreground/35" />
          </div>

          {/* Header */}
          <header className="px-4 pt-1 pb-3 border-b border-border/60 bg-background shrink-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[0.625rem] font-bold uppercase tracking-wider text-primary">
                    <Radio className="h-3 w-3 animate-pulse" />
                    Live Space
                  </span>
                  <span className="inline-flex items-center gap-1 text-[0.6875rem] text-muted-foreground tabular-nums">
                    <Users className="h-3 w-3" />
                    <RollingNumber value={Math.max(participants.length, activeRoom.member_count)} /> listening
                  </span>
                </div>
                <DialogTitle className="text-base font-bold leading-snug truncate">
                  {activeRoom.name}
                </DialogTitle>
                {(activeRoom.topic || activeRoom.description) && (
                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                    {activeRoom.topic || activeRoom.description}
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Minimize Space and keep listening"
                title="Minimize and keep listening"
                className="h-8 w-8 rounded-full shrink-0"
                onClick={() => {
                  setFullScreen(false);
                  minimizeSpace();
                }}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </header>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
            {audioBlocked && (
              <button
                type="button"
                onClick={unlockAudio}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-primary-foreground"
              >
                <Volume2 className="h-4 w-4" />
                Tap to enable live Space audio
              </button>
            )}

            {/* Audio Status Strip */}
            <div className="flex items-center justify-between border-b border-border/50 pb-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Volume2
                  className={`h-3.5 w-3.5 ${
                    micEnabled || remoteAudioCount > 0 || liveSpeakers.length > 0
                      ? "text-primary"
                      : "text-muted-foreground"
                  }`}
                />
                {!connected
                  ? "Connecting to Live Space…"
                  : micEnabled
                    ? "Mic live · Broadcasting audio"
                    : remoteAudioCount > 0
                      ? `Live audio connected (${remoteAudioCount} ${remoteAudioCount === 1 ? "speaker" : "speakers"})`
                      : canSpeak
                        ? "On stage · Tap Unmute to talk"
                        : "Listening · Waiting for host to speak"}
              </span>
              {floatingEmoji && (
                <span key={floatingEmoji.id} className="text-lg animate-bounce">
                  {floatingEmoji.emoji}
                </span>
              )}
            </div>

            {/* Stage: Primary Host, Co-Hosts, and Approved Speakers */}
            <section>
              <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground mb-3">
                Stage · {stageMembers.length}
                {cohostCount > 0 && ` (${cohostCount} ${cohostCount === 1 ? "Co-Host" : "Co-Hosts"})`}
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-4">
                {stageMembers.map((member) => {
                  const isSelf = member.user_id === userId;
                  const isUnmuted = isSelf ? micEnabled : member.micLive;
                  const remoteLevel = remoteSpeakingIds[member.user_id] ?? 0;
                  const activeRing = isSelf ? micEnabled : member.micLive;
                  const pulsingRing = isSelf ? micEnabled && micLevel > 10 : remoteLevel > 6;
                  const roleLabel =
                    member.role === "host"
                      ? "Host"
                      : member.role === "cohost"
                        ? "Co-Host"
                        : "Speaker";
                  const name = member.profile?.full_name || "Investor";
                  return (
                    <div key={member.id} className="flex flex-col items-center text-center">
                      <div className="relative">
                        <Avatar
                          className={`h-14 w-14 transition-shadow ${
                            pulsingRing
                              ? "ring-4 ring-primary ring-offset-2 ring-offset-background"
                              : activeRing
                                ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                                : "ring-1 ring-border"
                          }`}
                        >
                          <AvatarImage src={member.profile?.avatar_url || ""} className="object-cover" />
                          <AvatarFallback className="bg-primary/15 text-primary font-bold">
                            {name.slice(0, 1).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        {(member.role === "host" || member.role === "cohost") && (
                          <span
                            title={roleLabel}
                            className="absolute -top-1 -left-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-background"
                          >
                            <Crown className="h-2.5 w-2.5" />
                          </span>
                        )}
                        <span
                          className={`absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full ring-2 ring-background ${
                            isUnmuted
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {isUnmuted ? <Mic className="h-3 w-3" /> : <MicOff className="h-3 w-3" />}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs font-semibold truncate max-w-full">
                        {isSelf ? "You" : name}
                      </p>
                      <p className="text-[0.625rem] font-medium text-primary">
                        {isUnmuted ? `${roleLabel} · Speaking` : roleLabel}
                      </p>

                      {/* Primary Host can promote Speakers to Co-Host (max 2) or demote Co-Hosts */}
                      {isHost && !isSelf && member.role === "speaker" && cohostCount < 2 && (
                        <button
                          type="button"
                          onClick={() => void promoteCoHost(member.user_id)}
                          className="mt-1 inline-flex items-center gap-0.5 text-[0.6rem] font-semibold text-primary hover:underline"
                        >
                          <Crown className="h-2.5 w-2.5" /> Make Co-Host
                        </button>
                      )}
                      {isHost && !isSelf && member.role === "cohost" && (
                        <button
                          type="button"
                          onClick={() => void demoteCoHost(member.user_id)}
                          className="mt-1 inline-flex items-center gap-0.5 text-[0.6rem] text-muted-foreground hover:text-destructive"
                        >
                          <UserMinus className="h-2.5 w-2.5" /> Remove Co-Host
                        </button>
                      )}
                      {canModerate && !isSelf && member.role === "speaker" && (
                        <button
                          type="button"
                          onClick={() => void demoteSpeaker(member.user_id)}
                          className="mt-0.5 inline-flex items-center gap-0.5 text-[0.6rem] text-muted-foreground hover:text-destructive"
                        >
                          <UserMinus className="h-2.5 w-2.5" /> Move off
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Speaker Requests — visible to Host AND Co-Hosts */}
            {requests.length > 0 && (
              <section className="border-t border-border/50 pt-4">
                <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-primary mb-3">
                  Requests to speak · {requests.length}
                </p>
                <div className="divide-y divide-border/40">
                  {requests.map((member) => {
                    const name = member.profile?.full_name || "Investor";
                    return (
                      <div key={member.id} className="flex items-center justify-between gap-2 py-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar className="h-8 w-8">
                            <AvatarImage src={member.profile?.avatar_url || ""} />
                            <AvatarFallback className="text-xs bg-primary/10 text-primary">
                              {name.slice(0, 1).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">
                              {member.user_id === userId ? "You" : name}
                            </p>
                            <p className="text-[0.625rem] text-primary">Requested mic</p>
                          </div>
                        </div>
                        {canModerate && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isHost && cohostCount < 2 && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 rounded-full px-2.5 text-[0.625rem]"
                                onClick={() => void promoteCoHost(member.user_id)}
                              >
                                <Crown className="h-3 w-3 mr-1 text-primary" />
                                Co-Host
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 rounded-full px-3 text-[0.6875rem] bg-primary text-primary-foreground"
                              onClick={() => void promoteSpeaker(member.user_id)}
                            >
                              <Check className="h-3 w-3 mr-1" />
                              Approve
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Listeners */}
            <section className="border-t border-border/50 pt-4">
              <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground mb-3">
                Listeners · {listeners.length}
              </p>
              {listeners.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Tap X above anytime to minimize and keep listening while browsing Continua.
                </p>
              ) : (
                <div className="grid grid-cols-4 gap-3">
                  {listeners.map((member) => {
                    const name = member.profile?.full_name || "Investor";
                    const isSelf = member.user_id === userId;
                    return (
                      <div key={member.id} className="flex flex-col items-center text-center">
                        <Avatar className="h-11 w-11">
                          <AvatarImage src={member.profile?.avatar_url || ""} />
                          <AvatarFallback className="text-xs bg-muted text-foreground font-semibold">
                            {name.slice(0, 1).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <p className="mt-1 text-[0.6875rem] font-medium truncate max-w-full">
                          {isSelf ? "You" : name}
                        </p>
                        {isHost && !isSelf && cohostCount < 2 && (
                          <button
                            type="button"
                            onClick={() => void promoteCoHost(member.user_id)}
                            className="mt-0.5 text-[0.5625rem] font-semibold text-primary hover:underline"
                          >
                            + Co-Host
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Bottom Space Controls */}
          <footer className="border-t border-border/70 bg-background px-4 py-3 shrink-0">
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
                    {micEnabled ? (
                      <Mic className="h-3.5 w-3.5 mr-1.5" />
                    ) : (
                      <MicOff className="h-3.5 w-3.5 mr-1.5" />
                    )}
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
                  onClick={() => void (isHost ? endSpace() : leaveSpace())}
                >
                  <PhoneOff className="h-3.5 w-3.5 mr-1" />
                  {isHost ? "End" : "Leave"}
                </Button>
              </div>
            </div>
          </footer>
        </DialogContent>
      </Dialog>
    </>
  );
}
