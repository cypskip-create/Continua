import { compileDataRequest, executeDataRequest } from "../data/browserData.js";

const UUID_RE = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const ALLOWED_SAMPLE_RATES = new Set([8000, 16000, 24000]);
const MAX_AUDIO_DATA_CHARS = 24576;
const MAX_BUFFERED_AUDIO_BYTES = 256 * 1024;
const DISCONNECT_GRACE_MS = 6000;
const ENDED_TTL_MS = 10 * 60 * 1000;

function isUuid(value) {
  return typeof value === "string" && UUID_RE.test(value);
}

function sendJson(socket, payload) {
  if (!socket || socket.readyState !== 1) return false;
  try {
    socket.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

async function runAuthedQuery(database, claims, table, method, search, body, prefer = "") {
  const compiled = compileDataRequest({ table, method, search, body, prefer });
  const result = await executeDataRequest(database, compiled, claims);
  return JSON.parse(result.json);
}

export async function defaultReadRoomAccess({ database, claims, roomId, userId }) {
  const [rooms, profiles] = await Promise.all([
    runAuthedQuery(
      database,
      claims,
      "rooms",
      "GET",
      new URLSearchParams({ select: "id,creator_id,is_live,room_type,is_private", id: `eq.${roomId}`, limit: "1" }),
    ),
    runAuthedQuery(
      database,
      claims,
      "profiles_public",
      "GET",
      new URLSearchParams({ select: "user_id,full_name,avatar_url,handle", user_id: `eq.${userId}`, limit: "1" }),
    ).catch(() => []),
  ]);
  const room = rooms[0] ?? null;
  if (!room) return null;
  const role = room.creator_id === userId ? "host" : "member";
  // Persist room membership with a valid DB role so member_count stays accurate.
  await runAuthedQuery(
    database,
    claims,
    "room_members",
    "POST",
    new URLSearchParams({ on_conflict: "room_id,user_id" }),
    { room_id: roomId, user_id: userId, role },
    "resolution=ignore-duplicates",
  ).catch(() => {});
  return {
    room,
    profile: profiles[0] ?? { user_id: userId, full_name: null, avatar_url: null, handle: null },
  };
}

export async function defaultMarkRoomEnded({ database, claims, roomId, userId }) {
  await runAuthedQuery(
    database,
    claims,
    "rooms",
    "PATCH",
    new URLSearchParams({ id: `eq.${roomId}`, creator_id: `eq.${userId}` }),
    { is_live: false },
  );
}

export async function defaultRemoveRoomMember({ database, claims, roomId, userId }) {
  await runAuthedQuery(
    database,
    claims,
    "room_members",
    "DELETE",
    new URLSearchParams({ room_id: `eq.${roomId}`, user_id: `eq.${userId}` }),
  ).catch(() => {});
}

/**
 * In-memory real-time coordinator and wideband voice audio relay for Continua
 * Live Audio Spaces. Rides on the existing authenticated `/api/v1/events`
 * WebSocket transport so Spaces use zero Postgres polling and zero extra HTTP
 * requests while active.
 */
export function createLiveSpaceHub({
  readRoomAccess = defaultReadRoomAccess,
  markRoomEnded = defaultMarkRoomEnded,
  removeRoomMember = defaultRemoveRoomMember,
  disconnectGraceMs = DISCONNECT_GRACE_MS,
} = {}) {
  /** @type {Map<string, { roomId: string, hostId: string, participants: Map<string, any> }>} */
  const spaces = new Map();
  /** @type {Map<string, number>} */
  const endedSpaces = new Map();
  /** @type {Map<any, Set<string>>} */
  const socketSpaces = new Map();

  function pruneEnded() {
    const cutoff = Date.now() - ENDED_TTL_MS;
    for (const [id, endedAt] of endedSpaces) {
      if (endedAt < cutoff) endedSpaces.delete(id);
    }
  }

  function serializeParticipants(space) {
    const list = [];
    for (const p of space.participants.values()) {
      list.push({
        id: `${space.roomId}:${p.userId}`,
        room_id: space.roomId,
        user_id: p.userId,
        role: p.role,
        handRaised: Boolean(p.handRaised),
        micLive: Boolean(p.micLive),
        profile: p.profile ?? { user_id: p.userId, full_name: null, avatar_url: null, handle: null },
      });
    }
    list.sort((a, b) => {
      const rank = (r) => (r === "host" ? 0 : r === "speaker" ? 1 : 2);
      return rank(a.role) - rank(b.role);
    });
    return list;
  }

  function broadcastState(space) {
    const payload = {
      type: "space_state",
      roomId: space.roomId,
      hostId: space.hostId,
      participants: serializeParticipants(space),
    };
    const encoded = JSON.stringify(payload);
    for (const p of space.participants.values()) {
      for (const sock of p.sockets) {
        if (sock.readyState === 1) {
          try {
            sock.send(encoded);
          } catch {
            /* ignore closed socket */
          }
        }
      }
    }
  }

  function sendToUser(space, targetUserId, payload) {
    const target = space.participants.get(targetUserId);
    if (!target) return;
    const encoded = JSON.stringify(payload);
    for (const sock of target.sockets) {
      if (sock.readyState === 1) {
        try {
          sock.send(encoded);
        } catch {
          /* ignore */
        }
      }
    }
  }

  function trackSocket(socket, roomId) {
    let set = socketSpaces.get(socket);
    if (!set) {
      set = new Set();
      socketSpaces.set(socket, set);
    }
    set.add(roomId);
  }

  function untrackSocket(socket, roomId) {
    const set = socketSpaces.get(socket);
    if (!set) return;
    set.delete(roomId);
    if (set.size === 0) socketSpaces.delete(socket);
  }

  function removeParticipantImmediate(roomId, userId) {
    const space = spaces.get(roomId);
    if (!space) return;
    const participant = space.participants.get(userId);
    if (!participant) return;
    if (participant.leaveTimer) {
      clearTimeout(participant.leaveTimer);
      participant.leaveTimer = null;
    }
    for (const sock of participant.sockets) {
      untrackSocket(sock, roomId);
    }
    space.participants.delete(userId);
    if (space.participants.size === 0) {
      spaces.delete(roomId);
      return;
    }
    broadcastState(space);
  }

  async function handleJoin({ socket, userId, claims, database, roomId }) {
    if (!isUuid(roomId)) {
      sendJson(socket, { type: "space_error", roomId, message: "Invalid Space ID" });
      return;
    }
    pruneEnded();
    if (endedSpaces.has(roomId)) {
      sendJson(socket, { type: "space_ended", roomId, reason: "ended" });
      return;
    }
    const access = await readRoomAccess({ database, claims, roomId, userId });
    if (!access?.room) {
      sendJson(socket, { type: "space_error", roomId, message: "Space not found or unavailable" });
      return;
    }
    if (access.room.is_live === false) {
      endedSpaces.set(roomId, Date.now());
      sendJson(socket, { type: "space_ended", roomId, reason: "ended" });
      return;
    }
    if (socket.readyState !== 1) return;

    let space = spaces.get(roomId);
    if (!space) {
      space = {
        roomId,
        hostId: access.room.creator_id,
        participants: new Map(),
      };
      spaces.set(roomId, space);
    }

    let participant = space.participants.get(userId);
    if (!participant) {
      participant = {
        userId,
        role: userId === space.hostId ? "host" : "listener",
        handRaised: false,
        micLive: false,
        profile: access.profile,
        sockets: new Set(),
        leaveTimer: null,
      };
      space.participants.set(userId, participant);
    } else {
      if (participant.leaveTimer) {
        clearTimeout(participant.leaveTimer);
        participant.leaveTimer = null;
      }
      if (access.profile) participant.profile = access.profile;
      if (userId === space.hostId) participant.role = "host";
    }

    participant.sockets.add(socket);
    trackSocket(socket, roomId);
    broadcastState(space);
  }

  async function handleLeave({ socket, userId, claims, database, roomId }) {
    if (!isUuid(roomId)) return;
    const space = spaces.get(roomId);
    if (space) {
      const participant = space.participants.get(userId);
      if (participant) {
        participant.sockets.delete(socket);
        untrackSocket(socket, roomId);
        if (participant.sockets.size === 0) {
          removeParticipantImmediate(roomId, userId);
        } else {
          broadcastState(space);
        }
      }
    }
    if (database && claims) {
      await removeRoomMember({ database, claims, roomId, userId });
    }
  }

  async function handleEnd({ userId, claims, database, roomId }) {
    if (!isUuid(roomId)) return;
    const space = spaces.get(roomId);
    // Verify host permission: either in-memory hostId matches or DB creator_id matches.
    let authorizedHost = space ? space.hostId === userId : false;
    if (!authorizedHost && database && claims) {
      const access = await readRoomAccess({ database, claims, roomId, userId }).catch(() => null);
      authorizedHost = Boolean(access?.room && access.room.creator_id === userId);
    }
    if (!authorizedHost) return;

    endedSpaces.set(roomId, Date.now());
    if (space) {
      const encoded = JSON.stringify({ type: "space_ended", roomId, endedBy: userId });
      for (const participant of space.participants.values()) {
        if (participant.leaveTimer) {
          clearTimeout(participant.leaveTimer);
          participant.leaveTimer = null;
        }
        for (const sock of participant.sockets) {
          untrackSocket(sock, roomId);
          if (sock.readyState === 1) {
            try {
              sock.send(encoded);
            } catch {
              /* ignore */
            }
          }
        }
      }
      spaces.delete(roomId);
    }

    if (database && claims) {
      await markRoomEnded({ database, claims, roomId, userId }).catch(() => {});
    }
  }

  function handleMic({ userId, roomId, muted }) {
    if (!isUuid(roomId)) return;
    const space = spaces.get(roomId);
    if (!space) return;
    const participant = space.participants.get(userId);
    if (!participant) return;
    if (participant.role !== "host" && participant.role !== "speaker") return;
    participant.micLive = muted === false;
    broadcastState(space);
  }

  function handleHand({ userId, roomId, raised }) {
    if (!isUuid(roomId)) return;
    const space = spaces.get(roomId);
    if (!space) return;
    const participant = space.participants.get(userId);
    if (!participant || participant.role !== "listener") return;
    const nextRaised = Boolean(raised);
    participant.handRaised = nextRaised;
    broadcastState(space);
    if (nextRaised) {
      sendToUser(space, space.hostId, {
        type: "space_hand_request",
        roomId,
        userId,
        profile: participant.profile,
      });
    }
  }

  function handleRole({ userId, roomId, targetUserId, role }) {
    if (!isUuid(roomId) || !isUuid(targetUserId)) return;
    if (role !== "speaker" && role !== "listener") return;
    const space = spaces.get(roomId);
    if (!space || space.hostId !== userId || targetUserId === space.hostId) return;
    const target = space.participants.get(targetUserId);
    if (!target) return;
    target.role = role;
    target.handRaised = false;
    if (role === "listener") {
      target.micLive = false;
    }
    broadcastState(space);
    sendToUser(space, targetUserId, {
      type: "space_role_changed",
      roomId,
      role,
    });
  }

  function handleReact({ userId, roomId, emoji }) {
    if (!isUuid(roomId) || typeof emoji !== "string" || !emoji || emoji.length > 8) return;
    const space = spaces.get(roomId);
    if (!space || !space.participants.has(userId)) return;
    const encoded = JSON.stringify({ type: "space_react", roomId, from: userId, emoji });
    for (const p of space.participants.values()) {
      for (const sock of p.sockets) {
        if (sock.readyState === 1) {
          try {
            sock.send(encoded);
          } catch {
            /* ignore */
          }
        }
      }
    }
  }

  function handleAudio({ userId, roomId, seq, sampleRate, data, level }) {
    if (!isUuid(roomId)) return;
    if (typeof data !== "string" || data.length === 0 || data.length > MAX_AUDIO_DATA_CHARS) return;
    const rate = Number(sampleRate);
    if (!ALLOWED_SAMPLE_RATES.has(rate)) return;
    const space = spaces.get(roomId);
    if (!space) return;
    const sender = space.participants.get(userId);
    if (!sender) return;
    if ((sender.role !== "host" && sender.role !== "speaker") || !sender.micLive) return;

    const encoded = JSON.stringify({
      type: "space_audio",
      roomId,
      from: userId,
      seq: Number.isFinite(Number(seq)) ? Number(seq) : 0,
      sampleRate: rate,
      level: Number.isFinite(Number(level)) ? Math.max(0, Math.min(100, Math.round(Number(level)))) : 0,
      data,
    });

    for (const participant of space.participants.values()) {
      if (participant.userId === userId) continue;
      for (const sock of participant.sockets) {
        if (sock.readyState === 1 && sock.bufferedAmount <= MAX_BUFFERED_AUDIO_BYTES) {
          try {
            sock.send(encoded);
          } catch {
            /* ignore */
          }
        }
      }
    }
  }

  function handleDisconnect(socket, userId) {
    const rooms = socketSpaces.get(socket);
    if (!rooms) return;
    const roomIds = [...rooms];
    socketSpaces.delete(socket);
    for (const roomId of roomIds) {
      const space = spaces.get(roomId);
      if (!space) continue;
      const participant = space.participants.get(userId);
      if (!participant) continue;
      participant.sockets.delete(socket);
      if (participant.sockets.size === 0) {
        // Keep brief grace window so mobile Wi-Fi/cellular switches reconnect cleanly.
        participant.micLive = false;
        broadcastState(space);
        if (participant.leaveTimer) clearTimeout(participant.leaveTimer);
        participant.leaveTimer = setTimeout(() => {
          const currentSpace = spaces.get(roomId);
          const current = currentSpace?.participants.get(userId);
          if (current && current.sockets.size === 0) {
            removeParticipantImmediate(roomId, userId);
          }
        }, disconnectGraceMs);
        participant.leaveTimer?.unref?.();
      }
    }
  }

  function canSendAudio(userId, roomId) {
    if (!isUuid(roomId)) return false;
    const space = spaces.get(roomId);
    if (!space) return false;
    const participant = space.participants.get(userId);
    return Boolean(participant && (participant.role === "host" || participant.role === "speaker") && participant.micLive);
  }

  function stop() {
    for (const space of spaces.values()) {
      for (const p of space.participants.values()) {
        if (p.leaveTimer) clearTimeout(p.leaveTimer);
      }
    }
    spaces.clear();
    socketSpaces.clear();
    endedSpaces.clear();
  }

  return {
    handleJoin,
    handleLeave,
    handleEnd,
    handleMic,
    handleHand,
    handleRole,
    handleReact,
    handleAudio,
    handleDisconnect,
    canSendAudio,
    stop,
  };
}
