import { useState, useEffect, useCallback } from "react";
import { usePageRefresh } from "./usePageRefresh";
import { supabase } from "@/integrations/continua/browserClient";
import { useAuth } from "./useAuth";
import { useProfile } from "./useProfile";

export interface Room {
  id: string;
  creator_id: string;
  name: string;
  description: string | null;
  category: string;
  room_type: "text" | "live" | "scheduled";
  is_private: boolean;
  is_live: boolean;
  scheduled_at: string | null;
  topic: string | null;
  cover_url: string | null;
  member_count: number;
  online_count: number;
  created_at: string;
  is_member?: boolean;
}

export interface CreateRoomInput {
  name: string;
  description?: string;
  category?: string;
  room_type?: "text" | "live" | "scheduled";
  is_private?: boolean;
  scheduled_at?: string | null;
  topic?: string;
}

let __roomsCache: Room[] | null = null;

export function useRooms() {
  const { user } = useAuth();
  const { profile } = useProfile();
  const [rooms, setRooms] = useState<Room[]>(__roomsCache || []);
  const [loading, setLoading] = useState(!__roomsCache);

  const canCreateRoom =
    profile?.subscription_plan === "premium" ||
    profile?.subscription_plan === "premium_plus";

  const loadRooms = useCallback(async () => {
    const [{ data: roomData }, memberRes] = await Promise.all([
      supabase
        .from("rooms")
        .select("id, creator_id, name, description, category, room_type, is_private, is_live, scheduled_at, topic, cover_url, member_count, online_count, created_at")
        .order("created_at", { ascending: false })
        .limit(100),
      user
        ? supabase.from("room_members").select("room_id").eq("user_id", user.id)
        : Promise.resolve({ data: [] as { room_id: string }[] }),
    ]);
    const memberRows = (memberRes.data ?? []) as { room_id: string }[];
    const memberSet = new Set(memberRows.map((m) => m.room_id));
    const rawRooms = (roomData ?? []) as Room[];
    const enriched = rawRooms.map((r) => ({
      ...r,
      is_member: memberSet.has(r.id),
    }));
    setRooms(enriched);
    __roomsCache = enriched;
    setLoading(false);
  }, [user]);

  usePageRefresh(loadRooms);

  useEffect(() => {
    let active = true;
    void Promise.resolve()
      .then(() => loadRooms())
      .catch(() => {
        if (active) setLoading(false);
      });
    const onChanged = () => {
      if (active) void loadRooms();
    };
    const onEnded = (event: Event) => {
      const endedId = (event as CustomEvent<{ roomId?: string }>).detail?.roomId;
      if (!active || !endedId) return;
      setRooms((prev) => {
        const next = prev.map((r) => (r.id === endedId ? { ...r, is_live: false } : r));
        __roomsCache = next;
        return next;
      });
    };
    window.addEventListener("continua:rooms-changed", onChanged);
    window.addEventListener("continua:room-ended", onEnded);
    const pollId = window.setInterval(() => {
      if (active && document.visibilityState === "visible") {
        void loadRooms();
      }
    }, 60_000);
    return () => {
      active = false;
      window.removeEventListener("continua:rooms-changed", onChanged);
      window.removeEventListener("continua:room-ended", onEnded);
      window.clearInterval(pollId);
    };
  }, [loadRooms]);

  const createRoom = async (input: CreateRoomInput) => {
    if (!user) return { error: { message: "Sign in required" } };
    if (!canCreateRoom) {
      return {
        error: {
          message: "Creating rooms and Live Audio Spaces requires a Premium or Premium Plus plan.",
        },
      };
    }
    const { data, error } = await supabase
      .from("rooms")
      .insert({
        creator_id: user.id,
        name: input.name,
        description: input.description || null,
        category: input.category || "General",
        room_type: input.room_type || "text",
        is_private: !!input.is_private,
        scheduled_at: input.scheduled_at || null,
        topic: input.topic || null,
        is_live: input.room_type === "live",
      })
      .select()
      .single();
    if (error) return { error };
    const created = data as Room;
    await supabase
      .from("room_members")
      .upsert(
        { room_id: created.id, user_id: user.id, role: "host" },
        { onConflict: "room_id,user_id", ignoreDuplicates: true },
      );
    await loadRooms();
    return { data: { ...created, is_member: true } as Room };
  };

  const joinRoom = async (roomId: string, role: "member" | "host" = "member") => {
    if (!user) return { error: { message: "Sign in required" } };
    const { error } = await supabase
      .from("room_members")
      .upsert(
        { room_id: roomId, user_id: user.id, role },
        { onConflict: "room_id,user_id", ignoreDuplicates: true },
      );
    if (!error) {
      setRooms((prev) =>
        prev.map((r) =>
          r.id === roomId
            ? {
                ...r,
                is_member: true,
                member_count: r.is_member ? r.member_count : r.member_count + 1,
              }
            : r,
        ),
      );
    }
    return { error };
  };

  const leaveRoom = async (roomId: string) => {
    if (!user) return { error: { message: "Sign in required" } };
    const { error } = await supabase
      .from("room_members")
      .delete()
      .eq("room_id", roomId)
      .eq("user_id", user.id);
    if (!error) {
      setRooms((prev) =>
        prev.map((r) =>
          r.id === roomId
            ? { ...r, is_member: false, member_count: Math.max(0, r.member_count - 1) }
            : r,
        ),
      );
    }
    return { error };
  };

  const endLiveRoom = async (roomId: string) => {
    if (!user) return { error: { message: "Sign in required" } };
    const { error } = await supabase
      .from("rooms")
      .update({ is_live: false })
      .eq("id", roomId)
      .eq("creator_id", user.id);
    if (!error) {
      setRooms((prev) =>
        prev.map((r) => (r.id === roomId ? { ...r, is_live: false } : r)),
      );
    }
    return { error };
  };

  return {
    rooms,
    loading,
    canCreateRoom,
    refetch: loadRooms,
    createRoom,
    joinRoom,
    leaveRoom,
    endLiveRoom,
  };
}
