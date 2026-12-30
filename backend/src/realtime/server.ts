/**
 * realtime/server.ts — socket.io Server attached to Fastify's HTTP server.
 *
 * Call `initRealtime(httpServer)` once from index.ts after the Fastify server
 * is listening.  The function:
 *
 *  1. Creates a socket.io Server (CORS open, path /messenger, same as legacy).
 *  2. Wires the Redis adapter (pub/sub pair via `getRedis()`) when REDIS_URL is
 *     set; gracefully degrades to single-instance when Redis is unavailable.
 *  3. Registers the `io.use` handshake-auth middleware:
 *       - reads `{userId, token}` from `socket.handshake.auth`
 *       - calls `verifyToken(db, userId, token)` (defined below)
 *       - sets `socket.data.user = { userId, bomUserId }` on success
 *       - calls `next(new Error('unauthorized'))` on failure
 *  4. Calls `setIo(io)` on the RealtimeBus so fan-out is live.
 *
 * verifyToken
 * -----------
 * Looks up `messenger_users` by `user_id` to get `bom_user_id`, then delegates
 * real-user token confirmation to the session store (SessionStore.verifyToken).
 * Bots (null bom_user_id) may connect when `token === process.env.MESSENGER_BOT_TOKEN`.
 */

import type { Server as HttpServer } from 'http';
import { Server, type Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import { getDb } from '../data/db.js';
import { isValidToken } from '../auth/identity.js';
import { verifyToken as verifyTokenStore } from '../auth/sessionStore.js';
import { getRedis } from '../config/redis.js';
import { openConnection, closeConnection, renewConnection, isOnline } from '../messaging/presence.js';
import { setIo, getBus } from './RealtimeBus.js';
import { clientReporter, countChat } from './studyChatStats.js';
import * as messageHandlers from './handlers/message.js';
import * as reactionHandlers from './handlers/reaction.js';
import * as typingHandlers from './handlers/typing.js';
import * as readHandlers from './handlers/read.js';
import * as actionHandlers from './handlers/action.js';
import { channelRoom, userRoom, publicChannelRoom, withAdmission } from './rooms.js';
import { getChannelAccess, notificationAudience } from '../messaging/policy.js';

// ─── Token verification ───────────────────────────────────────────────────────

/**
 * Verify that `token` is valid for `userId`.
 *
 * Flow:
 *  1. Look up `messenger_users` by `user_id` → get `bom_user_id`.
 *  2. If `bom_user_id` is null → bot path: token must equal MESSENGER_BOT_TOKEN.
 *  3. Otherwise delegate to SessionStore.verifyToken to confirm the token belongs to that user.
 *
 * Returns `{ valid: true, bomUserId }` on success, `{ valid: false }` on any
 * failure (including DB errors — logged, never thrown).
 */
async function verifyToken(
  userId: string,
  token: string,
): Promise<{ valid: true; bomUserId: string | null } | { valid: false }> {
  try {
    // Reject junk tokens ("null"/""/...) up front — a stale bom_user_token row
    // with that literal value must never authenticate a socket as a real user.
    if (!isValidToken(token)) return { valid: false };

    const db = getDb();

    // Step 1: look up the messenger user row.
    const messengerUser = await db
      .selectFrom('messenger_users')
      .select(['user_id', 'bom_user_id'])
      .where('user_id', '=', userId)
      .executeTakeFirst();

    if (!messengerUser || messengerUser.user_id !== userId) return { valid: false };

    const bomUserId = messengerUser.bom_user_id ?? null;

    // Step 2: bot path (bom_user_id is null).
    if (bomUserId === null) {
      const botToken = process.env['MESSENGER_BOT_TOKEN'];
      if (botToken && token === botToken) {
        return { valid: true, bomUserId: null };
      }
      return { valid: false };
    }

    // Step 3: real user path — the session store owns bom_user_token now.
    const principal = await verifyTokenStore(db, token);
    return principal && principal.userId === bomUserId
      ? { valid: true, bomUserId }
      : { valid: false };
  } catch (err) {
    console.error('[realtime] verifyToken error:', err);
    return { valid: false };
  }
}

// ─── Channel room loader ──────────────────────────────────────────────────────

/**
 * Return all channel_urls the user is a member of (state = 'joined').
 * Used on connect to join the socket into the correct rooms.
 */
async function getUserChannelUrls(userId: string): Promise<string[]> {
  const db = getDb();
  const rows = await db.selectFrom('messenger_members').select('channel_url')
    .where('user_id', '=', userId).where('state', '=', 'joined').execute();
  const audience = await notificationAudience(db, userId, rows.map(row => row.channel_url));
  return [...audience].filter(([, access]) => access.joined && access.canRead).map(([url]) => url);
}

// ─── Redis adapter wiring ─────────────────────────────────────────────────────

/**
 * Attempt to wire the Redis adapter onto the socket.io Server.
 * Creates a dedicated pub/sub client pair (separate from the app's singleton)
 * as required by @socket.io/redis-adapter.
 *
 * Degrades to single-instance (no adapter) when:
 *  - REDIS_URL is not set
 *  - the existing getRedis() singleton is unavailable (no Redis)
 *  - the pub/sub clients fail to connect
 *
 * Logs the outcome either way.
 */
async function maybeWireRedisAdapter(io: Server): Promise<void> {
  const url = process.env['REDIS_URL'];
  if (!url) {
    console.info('[realtime] REDIS_URL not set — socket.io running in single-instance mode');
    return;
  }

  // Confirm the shared client is reachable before spending resources on a pair.
  const sharedClient = await getRedis();
  if (!sharedClient) {
    console.warn('[realtime] Redis unavailable — socket.io running in single-instance mode');
    return;
  }

  try {
    const pubClient = createClient({ url });
    const subClient = pubClient.duplicate();

    pubClient.on('error', (err: Error) =>
      console.error('[realtime] redis pub error:', err.message),
    );
    subClient.on('error', (err: Error) =>
      console.error('[realtime] redis sub error:', err.message),
    );

    await Promise.all([pubClient.connect(), subClient.connect()]);

    io.adapter(createAdapter(pubClient, subClient));
    console.info('[realtime] socket.io Redis adapter connected');
  } catch (err) {
    console.error(
      '[realtime] Redis adapter failed to connect — degrading to single-instance mode:',
      err,
    );
  }
}

// ─── Main export ──────────────────────────────────────────────────────────────

// ─── Injectable dependencies (test seam) ─────────────────────────────────────

/**
 * The I/O the realtime layer depends on. Production passes nothing and gets
 * the real implementations below; tests (test/helpers/realtimeServer.ts) stub
 * them so the full handshake/room/presence lifecycle runs with no DB, no Redis
 * and no real token.
 */
export interface RealtimeDeps {
  verifyToken: (
    userId: string,
    token: string,
  ) => Promise<{ valid: true; bomUserId: string | null } | { valid: false }>;
  getUserChannelUrls: (userId: string) => Promise<string[]>;
  getChannelAccess: (channelUrl: string, userId: string) => Promise<{ canRead: boolean }>;
  openConnection: typeof openConnection;
  closeConnection: typeof closeConnection;
  renewConnection: typeof renewConnection;
  isOnline: typeof isOnline;
  /** Wire the Redis adapter when REDIS_URL is set (default true). */
  wireRedis: boolean;
}

const defaultDeps: RealtimeDeps = {
  verifyToken,
  getUserChannelUrls,
  getChannelAccess: (channelUrl, userId) => getChannelAccess(getDb(), channelUrl, userId),
  openConnection,
  closeConnection,
  renewConnection,
  isOnline,
  wireRedis: true,
};

/**
 * Attach a socket.io Server to `httpServer` and configure auth + rooms +
 * presence.  Call this once from index.ts after Fastify is listening.
 * `overrides` is a test seam only — production passes nothing.
 */
export async function initRealtime(
  httpServer: HttpServer,
  overrides: Partial<RealtimeDeps> = {},
): Promise<Server> {
  const deps: RealtimeDeps = { ...defaultDeps, ...overrides };
  const io = new Server(httpServer, {
    cors: {
      // S (2026-09-08 security audit): restrict cross-origin socket connections
      // when SOCKET_CORS_ORIGIN is set (comma-separated allowlist). Falls back to
      // '*' so unset envs are unchanged; prod should set it to the language origins.
      origin: process.env.SOCKET_CORS_ORIGIN
        ? process.env.SOCKET_CORS_ORIGIN.split(',').map((o) => o.trim())
        : '*',
      methods: ['GET', 'POST'],
      credentials: true,
    },
    path: '/messenger',
    transports: ['websocket', 'polling'],
    pingTimeout: 60_000,
    pingInterval: 25_000,
  });

  // Wire Redis adapter if available.
  const localAdapter = io.adapter();
  if (deps.wireRedis) await maybeWireRedisAdapter(io);

  // ── Handshake auth middleware ─────────────────────────────────────────────
  io.use(async (socket: Socket, next: (err?: Error) => void) => {
    const auth = socket.handshake.auth as Record<string, unknown>;
    const userId = typeof auth['userId'] === 'string' ? auth['userId'] : undefined;
    const token = typeof auth['token'] === 'string' ? auth['token'] : undefined;

    if (!userId || !token) {
      countChat('auth_denied');
      return next(new Error('unauthorized'));
    }

    const result = await deps.verifyToken(userId, token);
    if (!result.valid) {
      countChat('auth_denied');
      return next(new Error('unauthorized'));
    }

    socket.data['user'] = { userId, bomUserId: result.bomUserId };
    return next();
  });

  const transitions = new Map<string, { next: number; current: number; pending: number }>();

  // ── Connection handler ────────────────────────────────────────────────────
  io.on('connection', async (socket: Socket) => {
    const user = socket.data['user'] as { userId: string; bomUserId: string | null };
    const { userId } = user;

    countChat('connected');
    socket.on('study_signal', clientReporter());

    // ── Live-write event handlers (task 2.3) ─────────────────────────────
    // Register FIRST (synchronous) — before the room-join/presence awaits below.
    // Otherwise a client that emits immediately after 'connect' races those
    // awaits and its event is silently dropped (no handler yet → no ack).
    // Handler registration doesn't depend on room membership.
    messageHandlers.register(socket, io);
    reactionHandlers.register(socket, io);
    typingHandlers.register(socket, io);
    readHandlers.register(socket, io);
    actionHandlers.register(socket, io); // study-group sync: fire_action/update_state

    const subscriptions = new Map<string, object>();
    socket.on('subscribe_public_channel', async (
      payload: { channelUrl?: string },
      ack?: (result: { success: boolean; error?: string }) => void,
    ) => {
      const channelUrl = payload?.channelUrl;
      if (typeof channelUrl !== 'string' || !channelUrl) return ack?.({ success: false, error: 'channel required' });
      const request = {};
      subscriptions.set(channelUrl, request);
      try {
        const success = await withAdmission(userId, async excluded => {
          const access = await deps.getChannelAccess(channelUrl, userId);
          if (!access.canRead || !socket.connected || excluded.has(channelUrl) || subscriptions.get(channelUrl) !== request) return false;
          await socket.join(publicChannelRoom(channelUrl));
          return !excluded.has(channelUrl) && subscriptions.get(channelUrl) === request;
        });
        ack?.(success ? { success } : { success, error: 'channel not readable' });
      } catch {
        ack?.({ success: false, error: 'channel not readable' });
      } finally {
        if (subscriptions.get(channelUrl) === request) subscriptions.delete(channelUrl);
      }
    });

    socket.on('unsubscribe_public_channel', async (
      payload: { channelUrl?: string },
      ack?: (result: { success: boolean }) => void,
    ) => {
      if (typeof payload?.channelUrl === 'string') {
        subscriptions.delete(payload.channelUrl);
        await socket.leave(publicChannelRoom(payload.channelUrl));
      }
      ack?.({ success: true });
    });

    let opening: Promise<boolean> | undefined;
    let syncRetry: NodeJS.Timeout | undefined;
    let heartbeat: NodeJS.Timeout | undefined;

    async function updatePresence(online: boolean) {
      const state = transitions.get(userId) ?? { next: 0, current: 0, pending: 0 };
      transitions.set(userId, state);
      const generation = ++state.next;
      state.pending++;
      try {
        if (online) {
          opening = deps.openConnection(userId, socket.id);
          const first = await opening;
          if (socket.connected) {
            heartbeat = setInterval(() => {
              deps.renewConnection(userId, socket.id).catch(err => {
                console.error('[realtime] presence renewal error:', err);
              });
            }, 30_000);
          }
          if (!first) return;
        } else if (!await deps.closeConnection(userId, socket.id)) {
          return;
        }

        if (generation < state.current) return;
        state.current = generation;
        const rooms = await deps.getUserChannelUrls(userId);
        if ((!online || !socket.connected) && await deps.isOnline(userId) !== online) return;
        if (generation !== state.current) return;
        for (const channelUrl of rooms) {
          getBus().emit('user_presence', channelRoom(channelUrl), { channelUrl, userId, isOnline: online });
        }
      } finally {
        if (--state.pending === 0) transitions.delete(userId);
      }
    }

    socket.once('disconnect', async () => {
      countChat('disconnected');
      clearTimeout(syncRetry);
      clearInterval(heartbeat);
      if (!opening) return;
      try {
        await opening;
        await updatePresence(false);
      } catch (err) {
        console.error('[realtime] disconnect handler error:', err);
      }
    });

    async function syncRooms(delay = 500) {
      try {
        await socket.join(userRoom(userId));
        await withAdmission(userId, async excluded => {
          const urls = await deps.getUserChannelUrls(userId);
          const rooms = urls.filter(url => !excluded.has(url)).map(channelRoom);
          if (socket.connected && rooms.length) await socket.join(rooms);
        });
      } catch {
        countChat('sync_error');
        if (socket.connected) syncRetry = setTimeout(() => syncRooms(Math.min(delay * 2, 30000)), delay);
        return;
      }
      if (!socket.connected) return;
      socket.emit('rooms_ready', {});
      await updatePresence(true).catch(() => console.warn('[realtime] presence unavailable'));
    }
    await syncRooms();
  });

  // Expose the io instance to the RealtimeBus fan-out seam.
  setIo(io, io.adapter() !== localAdapter);

  console.info('[realtime] socket.io server initialised on path /messenger');
  countChat('ready');
  return io;
}
