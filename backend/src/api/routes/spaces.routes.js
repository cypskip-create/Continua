import express from "express";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { BoundedMemoryRateStore } from "../middleware/sharedRateStore.js";
import { rateLimitClientIP } from "../middleware/edgeClientIdentity.js";
import { authenticationFailure } from "../../auth/authErrors.js";
import { sharedLiveSpaceHub } from "../../streaming/liveSpaceHub.js";

/**
 * Authenticated HTTP JSON transport for Live Audio Spaces, sharing the exact
 * same in-memory `liveSpaceHub` as the `/api/v1/events` WebSocket server.
 * Guarantees Live Spaces connect and stream audio reliably even on networks
 * or proxies where WebSocket upgrades fail.
 */
export function createLiveSpacesRouter({ database, verifyAccess, hub = sharedLiveSpaceHub }) {
  const router = express.Router();
  router.use(
    rateLimit({
      windowMs: 60_000,
      limit: 600,
      standardHeaders: false,
      legacyHeaders: false,
      store: new BoundedMemoryRateStore(),
      keyGenerator: (req, res) => ipKeyGenerator(rateLimitClientIP(req, res)),
    }),
  );
  router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    res.set("Pragma", "no-cache");
    next();
  });

  const requireIdentity = async (req, res) => {
    const token =
      req.header("x-user-token") ??
      req.header("authorization")?.replace(/^Bearer /i, "");
    if (!token) {
      res.status(401).json({ message: "Sign in to continue", code: "AUTH_REQUIRED" });
      return null;
    }
    try {
      return await verifyAccess(token);
    } catch (error) {
      const authErr = authenticationFailure(error);
      if (authErr.code === "AUTH_UNAVAILABLE") res.set("Retry-After", "5");
      res.status(authErr.status ?? 401).json({ message: authErr.message, code: authErr.code ?? "AUTH_FAILED" });
      return null;
    }
  };

  router.post("/:roomId/join", async (req, res) => {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    try {
      const result = await hub.handleJoin({
        socket: null,
        userId: identity.user.id,
        claims: identity.claims,
        database,
        roomId: req.params.roomId,
      });
      if (result?.error) return res.status(result.status ?? 400).json({ message: result.error });
      return res.json(result);
    } catch {
      return res.status(503).json({ message: "Could not join Live Space" });
    }
  });

  router.post("/:roomId/sync", async (req, res) => {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const result = await hub.handleHttpSync({
        userId: identity.user.id,
        claims: identity.claims,
        database,
        roomId: req.params.roomId,
        sinceEventSeq: body.sinceEventSeq,
        sinceAudioSeq: body.sinceAudioSeq,
        outgoingAudio: body.audio ?? null,
      });
      if (result?.error) return res.status(result.status ?? 400).json({ message: result.error });
      return res.json(result);
    } catch {
      return res.status(503).json({ message: "Live Space sync unavailable" });
    }
  });

  router.post("/:roomId/mic", async (req, res) => {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const state = hub.handleMic({
      userId: identity.user.id,
      roomId: req.params.roomId,
      muted: Boolean(req.body?.muted),
    });
    return res.json(state ?? { ok: false });
  });

  router.post("/:roomId/hand", async (req, res) => {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const state = hub.handleHand({
      userId: identity.user.id,
      roomId: req.params.roomId,
      raised: Boolean(req.body?.raised),
    });
    return res.json(state ?? { ok: false });
  });

  router.post("/:roomId/role", async (req, res) => {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const state = hub.handleRole({
      userId: identity.user.id,
      roomId: req.params.roomId,
      targetUserId: req.body?.targetUserId,
      role: req.body?.role,
    });
    return res.json(state ?? { ok: false });
  });

  router.post("/:roomId/react", async (req, res) => {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const result = hub.handleReact({
      userId: identity.user.id,
      roomId: req.params.roomId,
      emoji: req.body?.emoji,
    });
    return res.json(result ?? { ok: false });
  });

  router.post("/:roomId/leave", async (req, res) => {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    await hub.handleLeave({
      socket: null,
      userId: identity.user.id,
      claims: identity.claims,
      database,
      roomId: req.params.roomId,
    });
    return res.json({ ok: true });
  });

  router.post("/:roomId/end", async (req, res) => {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const result = await hub.handleEnd({
      userId: identity.user.id,
      claims: identity.claims,
      database,
      roomId: req.params.roomId,
    });
    if (!result.ended) return res.status(result.status ?? 403).json({ message: "Only the host can end this Space" });
    return res.json({ ended: true });
  });

  return router;
}
