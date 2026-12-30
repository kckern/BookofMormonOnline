/**
 * In-process socket.io server for client lifecycle tests (ClickUp 14ymvzx7wa1).
 *
 * Speaks the same /messenger protocol as backend/src/realtime/server.ts, minus the database:
 *   - handshake auth { userId, token } checked by a STUB verifier (only `tokens[userId]` passes;
 *     no real token is ever read or needed)
 *   - on connect: joins `user:<userId>` and the user's membership channel rooms
 *   - subscribe_public_channel / unsubscribe_public_channel join/leave `public:<channelUrl>` and ack
 * The backend half of the same ticket drives the REAL initRealtime() with stubbed deps
 * (backend/test/helpers/realtimeServer.ts); this one exists so the webapp suite needs no backend
 * checkout or TypeScript toolchain.
 *
 * Node-only (vitest runs in Node; the client under test is the real socket.io-client).
 */
import { createServer } from "node:http";
import { Server } from "socket.io";

export const publicRoom = (channelUrl) => `public:${channelUrl}`;

export async function startSocketServer({ tokens = {}, memberships = {} } = {}) {
  const http = createServer();
  const io = new Server(http, { path: "/messenger", cors: { origin: "*" } });
  const log = []; // [{ ev, userId, payload, sid }]

  io.use((socket, next) => {
    const { userId, token } = socket.handshake.auth || {};
    if (!userId || !token || tokens[userId] !== token) return next(new Error("unauthorized"));
    socket.data.userId = userId;
    return next();
  });

  io.on("connection", (socket) => {
    const { userId } = socket.data;
    log.push({ ev: "connection", userId, sid: socket.id });
    socket.join(`user:${userId}`);
    const rooms = memberships[userId] || [];
    if (rooms.length) socket.join(rooms);
    socket.emit("rooms_ready", {});
    socket.on("subscribe_public_channel", (payload, ack) => {
      log.push({ ev: "subscribe_public_channel", userId, payload, sid: socket.id });
      if (!payload?.channelUrl) return ack?.({ success: false });
      socket.join(publicRoom(payload.channelUrl));
      return ack?.({ success: true });
    });
    socket.on("unsubscribe_public_channel", (payload, ack) => {
      log.push({ ev: "unsubscribe_public_channel", userId, payload, sid: socket.id });
      if (payload?.channelUrl) socket.leave(publicRoom(payload.channelUrl));
      ack?.({ success: true });
    });
    socket.on("disconnect", (reason) => log.push({ ev: "disconnect", userId, payload: reason, sid: socket.id }));
  });

  await new Promise((r) => http.listen(0, "127.0.0.1", r));
  const { port } = http.address();

  return {
    io,
    log,
    url: `http://127.0.0.1:${port}`,
    count: (ev, userId) => log.filter((e) => e.ev === ev && (!userId || e.userId === userId)).length,
    /** server-side sockets currently connected for a user */
    socketsOf: (userId) => io.in(`user:${userId}`).fetchSockets(),
    /** rooms (minus the socket's own id room) of the user's first live socket */
    async roomsOf(userId) {
      const [s] = await io.in(`user:${userId}`).fetchSockets();
      return s ? [...s.rooms].filter((r) => r !== s.id).sort() : [];
    },
    /** Drop the transport under every socket of the user: the client sees "transport close" and
     *  auto-reconnects (a server-side socket.disconnect() would NOT be retried by the client). */
    async dropTransport(userId) {
      for (const s of io.of("/").sockets.values()) if (s.data.userId === userId) s.conn.close();
    },
    async close() {
      io.disconnectSockets(true);
      await new Promise((r) => io.close(() => r()));
    },
  };
}

/** Resolve when `pred()` is truthy (polls; tests only). */
export async function until(pred, { timeout = 5000, step = 20, what = "condition" } = {}) {
  const t0 = Date.now();
  // eslint-disable-next-line no-await-in-loop
  while (!(await pred())) {
    if (Date.now() - t0 > timeout) throw new Error(`timeout waiting for ${what}`);
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => setTimeout(r, step));
  }
}
