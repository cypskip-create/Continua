import { RollingNumber } from "@/components/shared/RollingNumber";
import { useState, useMemo } from "react";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { TopBar } from "@/components/shared/TopBar";
import { AnimatedEmptyScene } from "@/components/shared/AnimatedEmptyScene";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Search,
  Plus,
  Radio,
  Calendar,
  MessageSquare,
  Users,
  Lock,
  Loader2,
  Mic,
  Crown,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { useNavigate } from "react-router-dom";
import { useRooms, type Room, type CreateRoomInput } from "@/hooks/useRooms";
import { CreateRoomDialog } from "@/components/rooms/CreateRoomDialog";
import { RoomChatDialog } from "@/components/rooms/RoomChatDialog";
import { useLiveSpace } from "@/contexts/LiveSpaceContext";

const CATEGORIES = ["All", "General", "Markets", "Banking", "Telecom", "Energy", "Premium", "Beginners", "Strategy"];

export default function Rooms() {
  const { toast } = useToast();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { rooms, loading, canCreateRoom, createRoom, joinRoom, leaveRoom } = useRooms();
  const { activeRoom, joinSpace } = useLiveSpace();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [createOpen, setCreateOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [openTextRoom, setOpenTextRoom] = useState<Room | null>(null);

  const debouncedQuery = useDebouncedValue(searchQuery, 200);
  const normalizedQuery = debouncedQuery.trim().toLowerCase();

  const liveRooms = useMemo(
    () =>
      rooms.filter(
        (r) =>
          r.room_type === "live" &&
          r.is_live &&
          (!normalizedQuery || r.name.toLowerCase().includes(normalizedQuery)),
      ),
    [rooms, normalizedQuery],
  );
  const scheduledRooms = useMemo(
    () =>
      rooms.filter(
        (r) =>
          r.room_type === "scheduled" &&
          (!normalizedQuery || r.name.toLowerCase().includes(normalizedQuery)),
      ),
    [rooms, normalizedQuery],
  );
  const textRooms = useMemo(() => rooms.filter((r) => r.room_type === "text"), [rooms]);

  const filteredText = useMemo(
    () =>
      textRooms.filter((r) => {
        const matchesSearch = !normalizedQuery || r.name.toLowerCase().includes(normalizedQuery);
        const matchesCat = selectedCategory === "All" || r.category === selectedCategory;
        return matchesSearch && matchesCat;
      }),
    [textRooms, normalizedQuery, selectedCategory],
  );

  const handleOpenCreate = () => {
    if (!user) {
      navigate("/auth");
      return;
    }
    if (!canCreateRoom) {
      setUpgradeOpen(true);
      return;
    }
    setCreateOpen(true);
  };

  const handleCreateRoom = async (input: CreateRoomInput) => {
    const res = await createRoom(input);
    if (!res.error && res.data && res.data.room_type === "live") {
      await joinSpace(res.data);
    }
    return res;
  };

  const handleJoin = async (room: Room) => {
    if (!user) {
      navigate("/auth");
      return;
    }
    if (room.is_private && room.creator_id !== user.id) {
      toast({ title: "Private room", description: "You need an invite", variant: "destructive" });
      return;
    }
    if (room.room_type === "live") {
      await joinSpace(room);
      return;
    }
    if (room.is_member) {
      setOpenTextRoom(room);
      return;
    }
    const { error } = await joinRoom(room.id, "member");
    if (error) {
      toast({ title: "Could not join room", description: "Please try again.", variant: "destructive" });
      return;
    }
    toast({ title: `Joined ${room.name}` });
    setOpenTextRoom({ ...room, is_member: true });
  };

  const handleLeave = async (room: Room) => {
    const { error } = await leaveRoom(room.id);
    if (!error) toast({ title: "Left room" });
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      <TopBar
        title="Rooms"
        subtitle="Live audio spaces & text communities"
        showSearch={false}
        showBackButton
        backTo="/traders-hub"
      />

      <div className="px-4 pt-3 space-y-5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search spaces & text rooms…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 rounded-full h-9 text-xs bg-muted/40 border-border/60"
            />
          </div>
          <Button
            type="button"
            size="sm"
            className="h-9 rounded-full px-3.5 text-xs font-semibold shrink-0"
            onClick={handleOpenCreate}
          >
            {canCreateRoom ? <Plus className="h-3.5 w-3.5 mr-1" /> : <Crown className="h-3.5 w-3.5 mr-1" />}
            New
          </Button>
        </div>

        {loading && rooms.length === 0 ? (
          <div className="divide-y divide-border/50" role="status" aria-busy="true" aria-label="Loading rooms">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 py-3.5">
                <div className="skeleton h-10 w-10 rounded-full shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3.5 w-40" />
                  <div className="skeleton h-3 w-56" />
                </div>
                <div className="skeleton h-7 w-14 rounded-full shrink-0" />
              </div>
            ))}
          </div>
        ) : rooms.length === 0 ? (
          <div className="border-y border-border/60 py-10 text-center">
            <AnimatedEmptyScene scene="rooms" />
            <h3 className="text-base font-bold mb-1">Start a Live Space or Text Room</h3>
            <p className="text-xs text-muted-foreground mb-4">
              {canCreateRoom
                ? "Host live voice discussions on Kenyan stocks or create a persistent text community."
                : "Join public rooms and Live Audio Spaces for free, or upgrade to Premium to host your own."}
            </p>
            <Button className="rounded-full" size="sm" onClick={handleOpenCreate}>
              {canCreateRoom ? <Plus className="h-4 w-4 mr-1.5" /> : <Crown className="h-4 w-4 mr-1.5" />}
              {canCreateRoom ? "Create Room" : "Upgrade to Host"}
            </Button>
          </div>
        ) : (
          <>
            {liveRooms.length > 0 && (
              <Section
                title="Live Audio Spaces"
                icon={<Radio className="h-4 w-4 text-primary animate-pulse" />}
              >
                <div className="divide-y divide-border/60 border-t border-border/60">
                  {liveRooms.map((r) => (
                    <RoomRow
                      key={r.id}
                      room={r}
                      isActiveSpace={activeRoom?.id === r.id}
                      onJoin={() => void handleJoin(r)}
                      onLeave={() => void handleLeave(r)}
                    />
                  ))}
                </div>
              </Section>
            )}

            {scheduledRooms.length > 0 && (
              <Section title="Upcoming" icon={<Calendar className="h-4 w-4 text-primary" />}>
                <div className="divide-y divide-border/60 border-t border-border/60">
                  {scheduledRooms.map((r) => (
                    <div
                      key={r.id}
                      onClick={() => void handleJoin(r)}
                      className="flex items-center justify-between gap-3 py-3 cursor-pointer transition-colors active:bg-muted/25"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold truncate">{r.name}</span>
                          <Badge variant="outline" className="text-[0.5625rem] px-1.5 py-0">
                            {r.category}
                          </Badge>
                        </div>
                        {r.scheduled_at && (
                          <p className="text-[0.6875rem] text-primary mt-0.5 tabular-nums">
                            <RollingNumber value={new Date(r.scheduled_at).toLocaleString()} />
                          </p>
                        )}
                        {r.topic && (
                          <p className="text-xs text-muted-foreground truncate mt-0.5">{r.topic}</p>
                        )}
                      </div>
                      <Button size="sm" variant="outline" className="rounded-full h-7 text-[0.6875rem] shrink-0">
                        {r.is_member ? "Reminded" : "Remind me"}
                      </Button>
                    </div>
                  ))}
                </div>
              </Section>
            )}

            <Section
              title="Text Communities"
              icon={<MessageSquare className="h-4 w-4 text-primary" />}
            >
              <ScrollArea className="w-full whitespace-nowrap mb-2">
                <div className="flex gap-1.5 pb-1">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setSelectedCategory(c)}
                      className={`h-7 px-3 rounded-full text-xs font-semibold transition-colors ${
                        selectedCategory === c
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted/50 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
                <ScrollBar orientation="horizontal" />
              </ScrollArea>

              {filteredText.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-8 border-t border-border/50">
                  No text rooms in this category yet.
                </p>
              ) : (
                <div className="divide-y divide-border/60 border-t border-border/60">
                  {filteredText.map((r) => (
                    <RoomRow
                      key={r.id}
                      room={r}
                      isActiveSpace={false}
                      onJoin={() => void handleJoin(r)}
                      onLeave={() => void handleLeave(r)}
                    />
                  ))}
                </div>
              )}
            </Section>
          </>
        )}
      </div>

      <CreateRoomDialog open={createOpen} onOpenChange={setCreateOpen} onCreate={handleCreateRoom} />

      <RoomChatDialog
        open={!!openTextRoom}
        onOpenChange={(o) => !o && setOpenTextRoom(null)}
        room={openTextRoom}
      />

      {/* Premium / Premium Plus Hosting Gate Dialog */}
      <Dialog open={upgradeOpen} onOpenChange={setUpgradeOpen}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 text-primary mb-2">
              <Crown className="h-5 w-5" />
            </div>
            <DialogTitle className="text-base">Host Rooms &amp; Live Spaces</DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              Creating Text Rooms and hosting Live Audio Spaces is available on{" "}
              <strong className="text-foreground">Premium</strong> and{" "}
              <strong className="text-foreground">Premium Plus</strong> plans. You can still join
              any public room or listen to Live Spaces for free.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1 rounded-full text-xs"
              onClick={() => setUpgradeOpen(false)}
            >
              Not now
            </Button>
            <Button
              type="button"
              className="flex-1 rounded-full text-xs font-semibold"
              onClick={() => {
                setUpgradeOpen(false);
                navigate("/upgrade");
              }}
            >
              Upgrade plan
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-bold text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          {icon}
          {title}
        </h3>
      </div>
      {children}
    </section>
  );
}

function RoomRow({
  room,
  isActiveSpace,
  onJoin,
  onLeave,
}: {
  room: Room;
  isActiveSpace: boolean;
  onJoin: () => void;
  onLeave: () => void;
}) {
  const isLiveSpace = room.room_type === "live";
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onJoin}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onJoin();
        }
      }}
      className="py-3 flex items-center gap-3 cursor-pointer transition-colors active:bg-muted/25"
    >
      <div
        className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
          isLiveSpace ? "bg-primary text-primary-foreground" : "bg-primary/12 text-primary"
        }`}
      >
        {isLiveSpace ? <Mic className="h-4 w-4" /> : <MessageSquare className="h-4 w-4" />}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 truncate">
          <span className="font-bold text-sm truncate">{room.name}</span>
          {room.is_private && <Lock className="h-3 w-3 text-muted-foreground shrink-0" />}
          {isLiveSpace && room.is_live && (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-1.5 py-0.5 text-[0.5625rem] font-bold text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              LIVE AUDIO
            </span>
          )}
        </div>
        {(room.topic || room.description) && (
          <div className="text-xs text-muted-foreground truncate mt-0.5">
            {room.topic || room.description}
          </div>
        )}
        <div className="text-[0.6875rem] text-muted-foreground flex items-center gap-2 mt-1">
          <span className="text-primary/90 font-medium">{room.category}</span>
          <span>·</span>
          <span className="flex items-center gap-0.5 tabular-nums">
            <Users className="h-3 w-3" />
            <RollingNumber value={room.member_count} />
          </span>
        </div>
      </div>
      <Button
        type="button"
        size="sm"
        variant={isActiveSpace || room.is_member ? "outline" : "default"}
        className="rounded-full h-8 px-3.5 text-xs font-semibold shrink-0"
        onClick={(e) => {
          e.stopPropagation();
          onJoin();
        }}
      >
        {isActiveSpace ? "Listening" : isLiveSpace ? "Listen" : room.is_member ? "Open" : "Join"}
      </Button>
      {room.is_member && !isLiveSpace && (
        <button
          type="button"
          className="text-[0.65rem] text-muted-foreground hover:text-destructive px-1"
          onClick={(e) => {
            e.stopPropagation();
            onLeave();
          }}
        >
          Leave
        </button>
      )}
    </div>
  );
}
