import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocket } from "ws";

const HOST_ID = "11111111-1111-4111-8111-111111111111";
const LISTENER_ID = "22222222-2222-4222-8222-222222222222";
const ROOM_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const mocks = vi.hoisted(() => ({
  verifyAccess: vi.fn(async (token) => {
    if (token === "host-token") {
      return { user: { id: HOST_ID }, claims: { sub: HOST_ID } };
    }
    if (token === "listener-token") {
      return { user: { id: LISTENER_ID }, claims: { sub: LISTENER_ID } };
    }
    throw Error("Invalid token");
  }),
  readRoomAccess: vi.fn(async ({ roomId, userId }) => ({
    room: { id: roomId, creator_id: HOST_ID, is_live: true, room_type: "live", is_private: false },
    profile: {
      user_id: userId,
      full_name: userId === HOST_ID ? "Host User" : "Listener User",
      avatar_url: null,
      handle: userId === HOST_ID ? "host" : "listener",
    },
  })),
  markRoomEnded: vi.fn(async () => {}),
  removeRoomMember: vi.fn(async () => {}),
}));

vi.mock("../src/config/index.js", () => ({
  env: {
    API_KEY_AUTH_ENABLED: true,
    DEV_API_KEY: "fixture-only",
    ALLOWED_ORIGINS: ["https://continua.invalid"],
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  },
}));
vi.mock("../src/auth/runtime.js", () => ({
  getIdentityRuntime: () => ({ verifyAccess: mocks.verifyAccess, database: {} }),
}));
vi.mock("../src/services/apiKeyAccess.js", () => ({ findApiKey: async () => null }));

import { startWebSocketServer } from "../src/streaming/websocketServer.js";
import { createLiveSpaceHub } from "../src/streaming/liveSpaceHub.js";

let server;
let wss;
const sockets = [];

afterEach(async () => {
  for (const s of sockets.splice(0)) s.terminate();
  if (wss) {
    for (const c of wss.clients) c.terminate();
    await new Promise((r) => wss.close(r));
  }
  if (server) await new Promise((r) => server.close(r));
  server = null;
  wss = null;
  vi.clearAllMocks();
});

async function connectAuthed(token) {
  if (!server) {
    server = createServer();
    const hub = createLiveSpaceHub({
      readRoomAccess: mocks.readRoomAccess,
      markRoomEnded: mocks.markRoomEnded,
      removeRoomMember: mocks.removeRoomMember,
      disconnectGraceMs: 100,
    });
    wss = startWebSocketServer(server, {
      identityRuntime: { verifyAccess: mocks.verifyAccess, database: {} },
      liveSpaceHub: hub,
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
  }
  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/api/v1/events`, {
    origin: "https://continua.invalid",
  });
  sockets.push(socket);
  const queue = [];
  const waiters = [];
  socket.on("message", (raw) => {
    const parsed = JSON.parse(raw.toString());
    if (waiters.length > 0) {
      waiters.shift()(parsed);
    } else {
      queue.push(parsed);
    }
  });
  const nextMessage = async (predicate = () => true) => {
    while (true) {
      const msg = queue.length > 0 ? queue.shift() : await new Promise((r) => waiters.push(r));
      if (predicate(msg)) return msg;
    }
  };
  await once(socket, "open");
  socket.send(JSON.stringify({ action: "authenticate_user", token }));
  const auth = await nextMessage((m) => m.type === "authenticated_user");
  expect(auth.type).toBe("authenticated_user");
  return { socket, nextMessage };
}

describe("Live Audio Space real-time hub", () => {
  it("syncs mic unmute, relays audio, delivers mic requests to host, approves speaker, and ends for everyone", async () => {
    const host = await connectAuthed("host-token");
    const listener = await connectAuthed("listener-token");

    // 1. Both join Space
    host.socket.send(JSON.stringify({ action: "space_join", roomId: ROOM_ID }));
    const hostInit = await host.nextMessage((m) => m.type === "space_state");
    expect(hostInit.participants).toHaveLength(1);
    expect(hostInit.participants[0]).toMatchObject({ user_id: HOST_ID, role: "host", micLive: false });

    listener.socket.send(JSON.stringify({ action: "space_join", roomId: ROOM_ID }));
    const listenerState = await listener.nextMessage((m) => m.type === "space_state" && m.participants.length === 2);
    expect(listenerState.participants.map((p) => p.role)).toEqual(["host", "listener"]);

    // 2. Host unmutes -> listener immediately sees micLive: true and receives live audio
    host.socket.send(JSON.stringify({ action: "space_mic", roomId: ROOM_ID, muted: false }));
    const afterUnmute = await listener.nextMessage(
      (m) => m.type === "space_state" && m.participants.some((p) => p.user_id === HOST_ID && p.micLive),
    );
    expect(afterUnmute.participants.find((p) => p.user_id === HOST_ID)?.micLive).toBe(true);

    host.socket.send(
      JSON.stringify({
        action: "space_audio",
        roomId: ROOM_ID,
        seq: 1,
        sampleRate: 16000,
        level: 42,
        data: "AAAA////",
      }),
    );
    const audioFrame = await listener.nextMessage((m) => m.type === "space_audio");
    expect(audioFrame).toMatchObject({ from: HOST_ID, sampleRate: 16000, data: "AAAA////", level: 42 });

    // 3. Listener requests mic -> host receives state with handRaised: true AND hand request event
    listener.socket.send(JSON.stringify({ action: "space_hand", roomId: ROOM_ID, raised: true }));
    const hostSeesHand = await host.nextMessage(
      (m) => m.type === "space_state" && m.participants.some((p) => p.user_id === LISTENER_ID && p.handRaised),
    );
    expect(hostSeesHand.participants.find((p) => p.user_id === LISTENER_ID)?.handRaised).toBe(true);
    const handNotice = await host.nextMessage((m) => m.type === "space_hand_request");
    expect(handNotice.userId).toBe(LISTENER_ID);

    // 4. Non-host cannot end the Space
    listener.socket.send(JSON.stringify({ action: "space_end", roomId: ROOM_ID }));
    expect(mocks.markRoomEnded).not.toHaveBeenCalled();

    // 5. Host approves listener onto Stage -> listener becomes speaker, unmutes, and host hears listener!
    host.socket.send(
      JSON.stringify({ action: "space_role", roomId: ROOM_ID, targetUserId: LISTENER_ID, role: "speaker" }),
    );
    const promoted = await listener.nextMessage(
      (m) => m.type === "space_state" && m.participants.some((p) => p.user_id === LISTENER_ID && p.role === "speaker"),
    );
    expect(promoted.participants.find((p) => p.user_id === LISTENER_ID)?.handRaised).toBe(false);

    listener.socket.send(JSON.stringify({ action: "space_mic", roomId: ROOM_ID, muted: false }));
    await host.nextMessage(
      (m) => m.type === "space_state" && m.participants.some((p) => p.user_id === LISTENER_ID && p.micLive),
    );
    listener.socket.send(
      JSON.stringify({ action: "space_audio", roomId: ROOM_ID, seq: 1, sampleRate: 16000, level: 30, data: "BBBB" }),
    );
    const hostHearsSpeaker = await host.nextMessage((m) => m.type === "space_audio");
    expect(hostHearsSpeaker).toMatchObject({ from: LISTENER_ID, data: "BBBB" });

    // 6. Host ends Space -> listener immediately gets space_ended AND DB is marked is_live = false!
    host.socket.send(JSON.stringify({ action: "space_end", roomId: ROOM_ID }));
    const endedOnListener = await listener.nextMessage((m) => m.type === "space_ended");
    expect(endedOnListener).toMatchObject({ roomId: ROOM_ID, endedBy: HOST_ID });
    expect(mocks.markRoomEnded).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: ROOM_ID, userId: HOST_ID }),
    );

    // 7. Subsequent join attempt immediately receives space_ended
    const lateJoiner = await connectAuthed("listener-token");
    lateJoiner.socket.send(JSON.stringify({ action: "space_join", roomId: ROOM_ID }));
    const lateEnded = await lateJoiner.nextMessage((m) => m.type === "space_ended");
    expect(lateEnded.roomId).toBe(ROOM_ID);
  });

  it("removes only the listener when listener leaves while keeping host live", async () => {
    const host = await connectAuthed("host-token");
    const listener = await connectAuthed("listener-token");

    host.socket.send(JSON.stringify({ action: "space_join", roomId: ROOM_ID }));
    await host.nextMessage((m) => m.type === "space_state");
    listener.socket.send(JSON.stringify({ action: "space_join", roomId: ROOM_ID }));
    await host.nextMessage((m) => m.type === "space_state" && m.participants.length === 2);

    listener.socket.send(JSON.stringify({ action: "space_leave", roomId: ROOM_ID }));
    const afterLeave = await host.nextMessage((m) => m.type === "space_state" && m.participants.length === 1);
    expect(afterLeave.participants[0].user_id).toBe(HOST_ID);
    expect(mocks.markRoomEnded).not.toHaveBeenCalled();
  });

  it("bridges HTTP fallback and WebSocket participants seamlessly on the same hub", async () => {
    const hub = createLiveSpaceHub({
      readRoomAccess: mocks.readRoomAccess,
      markRoomEnded: mocks.markRoomEnded,
      removeRoomMember: mocks.removeRoomMember,
    });
    const hostJoin = await hub.handleJoin({
      socket: null,
      userId: HOST_ID,
      claims: { sub: HOST_ID },
      database: {},
      roomId: ROOM_ID,
    });
    expect(hostJoin.ended).toBe(false);
    expect(hostJoin.participants).toHaveLength(1);

    const listenerJoin = await hub.handleJoin({
      socket: null,
      userId: LISTENER_ID,
      claims: { sub: LISTENER_ID },
      database: {},
      roomId: ROOM_ID,
    });
    expect(listenerJoin.participants).toHaveLength(2);

    // Host unmutes & sends audio via HTTP sync
    hub.handleMic({ userId: HOST_ID, roomId: ROOM_ID, muted: false });
    await hub.handleHttpSync({
      userId: HOST_ID,
      claims: { sub: HOST_ID },
      database: {},
      roomId: ROOM_ID,
      outgoingAudio: { seq: 1, sampleRate: 16000, level: 48, data: "CCCC" },
    });

    // Listener receives host micLive: true AND audio frame via HTTP sync
    const listenerSync = await hub.handleHttpSync({
      userId: LISTENER_ID,
      claims: { sub: LISTENER_ID },
      database: {},
      roomId: ROOM_ID,
      sinceEventSeq: 0,
      sinceAudioSeq: 0,
    });
    expect(listenerSync.participants.find((p) => p.user_id === HOST_ID)?.micLive).toBe(true);
    expect(listenerSync.audioFrames).toHaveLength(1);
    expect(listenerSync.audioFrames[0]).toMatchObject({ from: HOST_ID, data: "CCCC" });

    // Listener requests mic -> host sees hand request via HTTP sync
    hub.handleHand({ userId: LISTENER_ID, roomId: ROOM_ID, raised: true });
    const hostSync = await hub.handleHttpSync({
      userId: HOST_ID,
      claims: { sub: HOST_ID },
      database: {},
      roomId: ROOM_ID,
      sinceEventSeq: 0,
      sinceAudioSeq: 0,
    });
    expect(hostSync.participants.find((p) => p.user_id === LISTENER_ID)?.handRaised).toBe(true);
    expect(hostSync.events.some((e) => e.type === "space_hand_request" && e.userId === LISTENER_ID)).toBe(true);

    // Host ends Space -> listener immediately gets ended: true
    await hub.handleEnd({ userId: HOST_ID, claims: { sub: HOST_ID }, database: {}, roomId: ROOM_ID });
    const afterEnd = await hub.handleHttpSync({
      userId: LISTENER_ID,
      claims: { sub: LISTENER_ID },
      database: {},
      roomId: ROOM_ID,
    });
    expect(afterEnd.ended).toBe(true);
  });

  it("supports X-Spaces Co-Hosts: primary host promotes co-host, co-host approves mic requests and speaks, co-host leaving keeps Space live", async () => {
    const THIRD_ID = "33333333-3333-4333-8333-333333333333";
    const hub = createLiveSpaceHub({
      readRoomAccess: async ({ roomId, userId }) => ({
        room: { id: roomId, creator_id: HOST_ID, is_live: true, room_type: "live", is_private: false },
        profile: { user_id: userId, full_name: userId.slice(0, 4), avatar_url: null, handle: null },
      }),
      markRoomEnded: mocks.markRoomEnded,
      removeRoomMember: mocks.removeRoomMember,
    });

    await hub.handleJoin({ socket: null, userId: HOST_ID, claims: { sub: HOST_ID }, database: {}, roomId: ROOM_ID });
    await hub.handleJoin({ socket: null, userId: LISTENER_ID, claims: { sub: LISTENER_ID }, database: {}, roomId: ROOM_ID });
    await hub.handleJoin({ socket: null, userId: THIRD_ID, claims: { sub: THIRD_ID }, database: {}, roomId: ROOM_ID });

    // Primary host promotes LISTENER_ID to co-host
    const afterCohost = hub.handleRole({ userId: HOST_ID, roomId: ROOM_ID, targetUserId: LISTENER_ID, role: "cohost" });
    expect(afterCohost?.participants.find((p) => p.user_id === LISTENER_ID)?.role).toBe("cohost");

    // Third user requests mic -> BOTH host and co-host receive hand request event
    hub.handleHand({ userId: THIRD_ID, roomId: ROOM_ID, raised: true });
    const cohostSync = await hub.handleHttpSync({ userId: LISTENER_ID, claims: { sub: LISTENER_ID }, database: {}, roomId: ROOM_ID, sinceEventSeq: 0 });
    expect(cohostSync.events.some((e) => e.type === "space_hand_request" && e.userId === THIRD_ID)).toBe(true);

    // Co-host approves THIRD_ID as speaker (allowed!), but cannot end the Space (denied!)
    const approved = hub.handleRole({ userId: LISTENER_ID, roomId: ROOM_ID, targetUserId: THIRD_ID, role: "speaker" });
    expect(approved?.participants.find((p) => p.user_id === THIRD_ID)?.role).toBe("speaker");

    const cohostEndAttempt = await hub.handleEnd({ userId: LISTENER_ID, claims: { sub: LISTENER_ID }, database: {}, roomId: ROOM_ID });
    expect(cohostEndAttempt.ended).toBe(false);

    // Co-host can unmute and broadcast audio
    hub.handleMic({ userId: LISTENER_ID, roomId: ROOM_ID, muted: false });
    expect(hub.canSendAudio(LISTENER_ID, ROOM_ID)).toBe(true);

    // Co-host leaves -> Space remains live for host and speaker
    await hub.handleLeave({ socket: null, userId: LISTENER_ID, claims: { sub: LISTENER_ID }, database: {}, roomId: ROOM_ID });
    const hostCheck = await hub.handleHttpSync({ userId: HOST_ID, claims: { sub: HOST_ID }, database: {}, roomId: ROOM_ID });
    expect(hostCheck.ended).toBe(false);
    expect(hostCheck.participants.map((p) => p.user_id)).toContain(THIRD_ID);
  });
});
