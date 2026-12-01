import { compileDataRequest, executeDataRequest } from "../data/browserData.js";

const UUID_RE = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const ALLOWED_SAMPLE_RATES = new Set([8000, 16000, 24000]);
const MAX_AUDIO_DATA_CHARS = 32768;
const MAX_BUFFERED_AUDIO_BYTES = 256 * 1024;
const DISCONNECT_GRACE_MS = 6000;
const HTTP_PRESENCE_TTL_MS = 18_000;
const ENDED_TTL_MS = 10 * 60 * 1000;
const MAX_AUDIO_RING = 40;
const MAX_EVENT_RING = 50;
const MAX_COHOSTS = 2;
const SPEAKER_ROLES = new Set(["host", "cohost", "speaker"]);
const MODERATOR_ROLES = new Set(["host", "cohost"]);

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
 * Shared in-memory coordinator and wideband voice audio relay for Continua
 * Live Audio Spaces. Serves BOTH real-time WebSocket (`/api/v1/events`) AND
 * HTTP JSON fallback (`/api/v1/spaces/*`) against the exact same Space state so
 * participants on either transport interact and hear each other seamlessly.
 */
export function createLiveSpaceHub({
  readRoomAccess = defaultReadRoomAccess,
  markRoomEnded = defaultMarkRoomEnded,
  removeRoomMember = defaultRemoveRoomMember,
  disconnectGraceMs = DISCONNECT_GRACE_MS,
  httpPresenceTtlMs = HTTP_PRESENCE_TTL_MS,
} = {}) {
  /** @type {Map<string, any>} */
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

  function pruneStaleHttpParticipants(space) {
    const cutoff = Date.now() - httpPresenceTtlMs;
    let changed = false;
    for (const [uid, p] of space.participants) {
      if (p.sockets.size === 0 && p.lastHttpSeen > 0 && p.lastHttpSeen < cutoff) {
        if (p.leaveTimer) clearTimeout(p.leaveTimer);
        space.participants.delete(uid);
        changed = true;
      }
    }
    if (space.participants.size === 0) {
      spaces.delete(space.roomId);
      return false;
    }
    if (changed) broadcastState(space);
    return true;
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
      const rank = (r) => (r === "host" ? 0 : r === "cohost" ? 1 : r === "speaker" ? 2 : 3);
      return rank(a.role) - rank(b.role);
    });
    return list;
  }

  function pushSpaceEvent(space, event) {
    space.eventSeq += 1;
    const stamped = { ...event, seq: space.eventSeq };
    space.eventRing.push(stamped);
    if (space.eventRing.length > MAX_EVENT_RING) {
      space.eventRing.splice(0, space.eventRing.length - MAX_EVENT_RING);
    }
    return stamped;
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

  async function joinParticipant({ socket = null, userId, claims, database, roomId }) {
    if (!isUuid(roomId)) {
      if (socket) sendJson(socket, { type: "space_error", roomId, message: "Invalid Space ID" });
      return { error: "Invalid Space ID", status: 400 };
    }
    pruneEnded();
    if (endedSpaces.has(roomId)) {
      if (socket) sendJson(socket, { type: "space_ended", roomId, reason: "ended" });
      return { ended: true, roomId };
    }
    const access = await readRoomAccess({ database, claims, roomId, userId });
    if (!access?.room) {
      if (socket) sendJson(socket, { type: "space_error", roomId, message: "Space not found or unavailable" });
      return { error: "Space not found or unavailable", status: 404 };
    }
    if (access.room.is_live === false) {
      endedSpaces.set(roomId, Date.now());
      if (socket) sendJson(socket, { type: "space_ended", roomId, reason: "ended" });
      return { ended: true, roomId };
    }
    if (socket && socket.readyState !== 1) return { closed: true };

    let space = spaces.get(roomId);
    if (!space) {
      space = {
        roomId,
        hostId: access.room.creator_id,
        participants: new Map(),
        audioSeq: 0,
        audioRing: [],
        eventSeq: 0,
        eventRing: [],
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
        lastHttpSeen: socket ? 0 : Date.now(),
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
      if (!socket) participant.lastHttpSeen = Date.now();
    }

    if (socket) {
      participant.sockets.add(socket);
      trackSocket(socket, roomId);
    }
    broadcastState(space);
    return {
      ended: false,
      roomId: space.roomId,
      hostId: space.hostId,
      participants: serializeParticipants(space),
      eventCursor: space.eventSeq,
      audioCursor: space.audioSeq,
    };
  }

  async function handleJoin({ socket, userId, claims, database, roomId }) {
    return joinParticipant({ socket, userId, claims, database, roomId });
  }

  async function handleLeave({ socket = null, userId, claims, database, roomId }) {
    if (!isUuid(roomId)) return { ok: true };
    const space = spaces.get(roomId);
    if (space) {
      const participant = space.participants.get(userId);
      if (participant) {
        if (socket) {
          participant.sockets.delete(socket);
          untrackSocket(socket, roomId);
        }
        if (!socket || participant.sockets.size === 0) {
          removeParticipantImmediate(roomId, userId);
        } else {
          broadcastState(space);
        }
      }
    }
    if (database && claims) {
      await removeRoomMember({ database, claims, roomId, userId });
    }
    return { ok: true };
  }

  async function handleEnd({ userId, claims, database, roomId }) {
    if (!isUuid(roomId)) return { ended: false, status: 400 };
    const space = spaces.get(roomId);
    let authorizedHost = space ? space.hostId === userId : false;
    if (!authorizedHost && database && claims) {
      const access = await readRoomAccess({ database, claims, roomId, userId }).catch(() => null);
      authorizedHost = Boolean(access?.room && access.room.creator_id === userId);
    }
    if (!authorizedHost) return { ended: false, status: 403 };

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
    return { ended: true };
  }

  function handleMic({ userId, roomId, muted }) {
    if (!isUuid(roomId)) return null;
    const space = spaces.get(roomId);
    if (!space) return null;
    const participant = space.participants.get(userId);
    if (!participant) return null;
    if (!SPEAKER_ROLES.has(participant.role)) return null;
    participant.micLive = muted === false;
    participant.lastHttpSeen = participant.sockets.size === 0 ? Date.now() : participant.lastHttpSeen;
    broadcastState(space);
    return { hostId: space.hostId, participants: serializeParticipants(space) };
  }

  function handleHand({ userId, roomId, raised }) {
    if (!isUuid(roomId)) return null;
    const space = spaces.get(roomId);
    if (!space) return null;
    const participant = space.participants.get(userId);
    if (!participant || participant.role !== "listener") return null;
    const nextRaised = Boolean(raised);
    participant.handRaised = nextRaised;
    broadcastState(space);
    if (nextRaised) {
      // Notify primary host AND all active co-hosts (just like X Spaces)
      for (const p of space.participants.values()) {
        if (!MODERATOR_ROLES.has(p.role)) continue;
        const notice = {
          type: "space_hand_request",
          roomId,
          to: p.userId,
          userId,
          profile: participant.profile,
        };
        pushSpaceEvent(space, notice);
        sendToUser(space, p.userId, notice);
      }
    }
    return { hostId: space.hostId, participants: serializeParticipants(space) };
  }

  function handleRole({ userId, roomId, targetUserId, role }) {
    if (!isUuid(roomId) || !isUuid(targetUserId)) return null;
    if (role !== "cohost" && role !== "speaker" && role !== "listener") return null;
    const space = spaces.get(roomId);
    if (!space || targetUserId === space.hostId) return null;
    const caller = space.participants.get(userId);
    const target = space.participants.get(targetUserId);
    if (!caller || !target) return null;

    const isPrimaryHost = userId === space.hostId;
    const isCoHost = caller.role === "cohost";
    if (!isPrimaryHost && !isCoHost) return null;

    // Only the primary host can promote/demote Co-Hosts (up to 2 co-hosts, matching X Spaces).
    if (role === "cohost" || target.role === "cohost") {
      if (!isPrimaryHost) return null;
      if (role === "cohost" && target.role !== "cohost") {
        let currentCohosts = 0;
        for (const p of space.participants.values()) {
          if (p.role === "cohost") currentCohosts += 1;
        }
        if (currentCohosts >= MAX_COHOSTS) return null;
      }
    }

    target.role = role;
    target.handRaised = false;
    if (role === "listener") {
      target.micLive = false;
    }
    broadcastState(space);
    const notice = { type: "space_role_changed", roomId, to: targetUserId, role };
    pushSpaceEvent(space, notice);
    sendToUser(space, targetUserId, notice);
    return { hostId: space.hostId, participants: serializeParticipants(space) };
  }

  function handleReact({ userId, roomId, emoji }) {
    if (!isUuid(roomId) || typeof emoji !== "string" || !emoji || emoji.length > 8) return null;
    const space = spaces.get(roomId);
    if (!space || !space.participants.has(userId)) return null;
    const payload = { type: "space_react", roomId, from: userId, emoji };
    pushSpaceEvent(space, payload);
    const encoded = JSON.stringify(payload);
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
    return { ok: true };
  }

  function handleAudio({ userId, roomId, seq, sampleRate, data, level }) {
    if (!isUuid(roomId)) return false;
    if (typeof data !== "string" || data.length === 0 || data.length > MAX_AUDIO_DATA_CHARS) return false;
    const rate = Number(sampleRate);
    if (!ALLOWED_SAMPLE_RATES.has(rate)) return false;
    const space = spaces.get(roomId);
    if (!space) return false;
    const sender = space.participants.get(userId);
    if (!sender) return false;
    if (!SPEAKER_ROLES.has(sender.role) || !sender.micLive) return false;

    space.audioSeq += 1;
    const frame = {
      type: "space_audio",
      roomId,
      from: userId,
      seq: space.audioSeq,
      clientSeq: Number.isFinite(Number(seq)) ? Number(seq) : 0,
      sampleRate: rate,
      level: Number.isFinite(Number(level)) ? Math.max(0, Math.min(100, Math.round(Number(level)))) : 0,
      data,
    };

    // Retain short audio ring so HTTP fallback listeners also hear live audio!
    space.audioRing.push(frame);
    if (space.audioRing.length > MAX_AUDIO_RING) {
      space.audioRing.splice(0, space.audioRing.length - MAX_AUDIO_RING);
    }

    const encoded = JSON.stringify(frame);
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
    return true;
  }

  async function handleHttpSync({
    userId,
    claims,
    database,
    roomId,
    sinceEventSeq = 0,
    sinceAudioSeq = 0,
    outgoingAudio = null,
  }) {
    if (!isUuid(roomId)) return { error: "Invalid Space ID", status: 400 };
    pruneEnded();
    if (endedSpaces.has(roomId)) {
      return { ended: true, roomId };
    }
    let space = spaces.get(roomId);
    if (!space || !space.participants.has(userId)) {
      const joined = await joinParticipant({ socket: null, userId, claims, database, roomId });
      if (joined.ended || joined.error) return joined;
      space = spaces.get(roomId);
    }
    if (!space) return { ended: true, roomId };
    const self = space.participants.get(userId);
    if (self) self.lastHttpSeen = Date.now();

    if (outgoingAudio && typeof outgoingAudio === "object") {
      handleAudio({
        userId,
        roomId,
        seq: outgoingAudio.seq,
        sampleRate: outgoingAudio.sampleRate,
        data: outgoingAudio.data,
        level: outgoingAudio.level,
      });
    }

    if (!pruneStaleHttpParticipants(space)) {
      return { ended: true, roomId };
    }

    const evSince = Number.isFinite(Number(sinceEventSeq)) ? Number(sinceEventSeq) : 0;
    const auSince = Number.isFinite(Number(sinceAudioSeq)) ? Number(sinceAudioSeq) : 0;

    const events = space.eventRing.filter(
      (ev) => ev.seq > evSince && (!ev.to || ev.to === userId),
    );
    const audioFrames = space.audioRing.filter(
      (f) => f.seq > auSince && f.from !== userId,
    );

    return {
      ended: false,
      roomId: space.roomId,
      hostId: space.hostId,
      participants: serializeParticipants(space),
      events,
      audioFrames,
      eventCursor: space.eventSeq,
      audioCursor: space.audioSeq,
    };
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
      const hasHttpPresence =
        participant.lastHttpSeen > 0 && Date.now() - participant.lastHttpSeen < httpPresenceTtlMs;
      if (participant.sockets.size === 0 && !hasHttpPresence) {
        participant.micLive = false;
        broadcastState(space);
        if (participant.leaveTimer) clearTimeout(participant.leaveTimer);
        participant.leaveTimer = setTimeout(() => {
          const currentSpace = spaces.get(roomId);
          const current = currentSpace?.participants.get(userId);
          const activeHttp =
            current && current.lastHttpSeen > 0 && Date.now() - current.lastHttpSeen < httpPresenceTtlMs;
          if (current && current.sockets.size === 0 && !activeHttp) {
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
    return Boolean(participant && SPEAKER_ROLES.has(participant.role) && participant.micLive);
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
    handleHttpSync,
    handleDisconnect,
    canSendAudio,
    stop,
  };
}

export const sharedLiveSpaceHub = createLiveSpaceHub();
