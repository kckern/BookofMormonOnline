/**
 * test/helpers/realtimeServer.ts — the REAL realtime layer, in process, token-free.
 *
 * Starts `initRealtime()` (the same function index.ts calls) on an ephemeral
 * port with its I/O stubbed through the `RealtimeDeps` seam:
 *
 *   - verifyToken        accepts exactly the token configured for that user
 *   - getUserChannelUrls returns the configured `channels` (read live, so a test
 *                        may mutate `users[id].channels` between connects)
 *   - getChannelAccess   `readable(channelUrl, userId)` (default: deny)
 *   - wireRedis: false   never touches REDIS_URL / getRedis()
 *
 * So handshake auth, connect-time room joins, public-channel subscribe, presence
 * broadcasts and disconnect run exactly as in production, with no DB, no Redis,
 * no network beyond localhost and no MESSENGER_TEST_TOKEN — safe for CI.
 *
 * RealtimeBus is a module singleton: initRealtime() calls setIo(io), so getBus()
 * in the same test file fans out through THIS server. Use one startRealtime() per
 * test file (vitest isolates modules per file) and always `await close()`.
 */

import { createServer, type Server as HttpServer } from 'node:http';
import type { Server as IoServer } from 'socket.io';
import { io as ioClient, type Socket as ClientSocket, type ManagerOptions, type SocketOptions } from 'socket.io-client';
import { initRealtime, type RealtimeDeps } from '../../src/realtime/server.js';

export interface RealtimeTestUser {
  token: string;
  channels: string[];
}

export interface StartRealtimeOptions {
  overrides?: Partial<RealtimeDeps>;
  users: Record<string, RealtimeTestUser>;
  /** getChannelAccess(...).canRead for subscribe_public_channel. Default: false. */
  readable?: (channelUrl: string, userId: string) => boolean;
}

export interface PresenceCall {
  op: 'online' | 'offline';
  userId: string;
}

export interface ConnectOptions {
  /** Override the configured token (e.g. a wrong one). `null` omits it. */
  token?: string | null;
  /** Raw handshake auth — replaces {userId, token} entirely. */
  auth?: Record<string, unknown>;
  /** Extra socket.io-client options (e.g. `reconnection: true`). */
  client?: Partial<ManagerOptions & SocketOptions>;
}

export interface RealtimeHarness {
  port: number;
  io: IoServer;
  users: Record<string, RealtimeTestUser>;
  presence: PresenceCall[];
  /** Open a client (not awaited). Tracked and closed by close(). */
  connect(userId: string, opts?: ConnectOptions): ClientSocket;
  /** Open a client and resolve once the server finished its connect-time setup. */
  connectReady(userId: string, opts?: ConnectOptions): Promise<ClientSocket>;
  /** Resolve once a (connected) client's server-side setup (room joins + presence) is done. */
  settled(client: ClientSocket): Promise<void>;
  /** Union of rooms the user's server-side sockets are in (excluding socket ids), sorted. */
  roomsOf(userId: string): Promise<string[]>;
  /** Number of server-side sockets for the user (via the personal room). */
  socketCount(userId: string): Promise<number>;
  close(): Promise<void>;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function startRealtime(opts: StartRealtimeOptions): Promise<RealtimeHarness> {
  const { users } = opts;
  const readable = opts.readable ?? (() => false);
  const presence: PresenceCall[] = [];
  const open = new Set<ClientSocket>();
  const connections = new Map<string, Set<string>>();

  const deps: RealtimeDeps = {
    verifyToken: async (userId, token) =>
      users[userId] && users[userId].token === token
        ? { valid: true, bomUserId: `bom-${userId}` }
        : { valid: false },
    getUserChannelUrls: async (userId) => [...(users[userId]?.channels ?? [])],
    getChannelAccess: async (channelUrl, userId) => ({ canRead: readable(channelUrl, userId) }),
    openConnection: async (userId, socketId) => {
      presence.push({ op: 'online', userId });
      const ids = connections.get(userId) ?? new Set<string>();
      const first = ids.size === 0;
      connections.set(userId, ids.add(socketId));
      return first;
    },
    closeConnection: async (userId, socketId) => {
      presence.push({ op: 'offline', userId });
      const ids = connections.get(userId);
      return !!ids?.delete(socketId) && ids.size === 0;
    },
    renewConnection: async () => {},
    isOnline: async userId => !!connections.get(userId)?.size,
    ...opts.overrides,
    wireRedis: false,
  };

  const httpServer: HttpServer = createServer();
  const io = await initRealtime(httpServer, deps);
  await new Promise<void>((res) => httpServer.listen(0, '127.0.0.1', res));
  const port = (httpServer.address() as { port: number }).port;

  function connect(userId: string, o: ConnectOptions = {}): ClientSocket {
    const token = o.token === undefined ? users[userId]?.token : o.token;
    const auth = o.auth ?? (token === null ? { userId } : { userId, token });
    const c = ioClient(`http://127.0.0.1:${port}`, {
      path: '/messenger',
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      ...o.client,
      auth,
    });
    open.add(c);
    return c;
  }

  async function settled(client: ClientSocket): Promise<void> {
    const deadline = Date.now() + 3000;
    for (;;) {
      const s = client.id ? io.of('/').sockets.get(client.id) : undefined;
      const userId = (s?.data['user'] as { userId?: string } | undefined)?.userId;
      if (s && userId && s.rooms.has(`user:${userId}`)) break;
      if (Date.now() > deadline) throw new Error('timeout waiting for server-side connect setup');
      await delay(5);
    }
    await delay(20);
  }

  async function connectReady(userId: string, o?: ConnectOptions): Promise<ClientSocket> {
    const c = connect(userId, o);
    if (!c.connected) {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('timeout waiting for connect')), 3000);
        c.once('connect', () => { clearTimeout(t); resolve(); });
        c.once('connect_error', (e) => { clearTimeout(t); reject(e); });
      });
    }
    await settled(c);
    return c;
  }

  async function roomsOf(userId: string): Promise<string[]> {
    const sockets = await io.in(`user:${userId}`).fetchSockets();
    const rooms = new Set<string>();
    for (const s of sockets) for (const r of s.rooms) if (r !== s.id) rooms.add(r);
    return [...rooms].sort();
  }

  async function socketCount(userId: string): Promise<number> {
    return (await io.in(`user:${userId}`).fetchSockets()).length;
  }

  async function close(): Promise<void> {
    for (const c of open) {
      c.io.opts.reconnection = false;
      c.removeAllListeners();
      c.close();
    }
    open.clear();
    io.disconnectSockets(true);
    await io.close(); // also closes the attached http server
    if (httpServer.listening) await new Promise<void>((res) => httpServer.close(() => res()));
  }

  return { port, io, users, presence, connect, connectReady, settled, roomsOf, socketCount, close };
}

/** Resolve on the next `event`, reject after `ms`. */
export function waitFor<T = unknown>(socket: ClientSocket, event: string, ms = 2000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for "${event}"`)), ms);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

/** Resolves 'received' | 'timeout' — for asserting a broadcast does NOT arrive. */
export function probe(socket: ClientSocket, event: string, ms = 300): Promise<'received' | 'timeout'> {
  return waitFor(socket, event, ms).then(() => 'received' as const, () => 'timeout' as const);
}

/** Collect every `event` payload a socket receives until the returned stop() is called. */
export function collect<T = unknown>(socket: ClientSocket, event: string): { items: T[]; stop: () => void } {
  const items: T[] = [];
  const fn = (p: T) => { items.push(p); };
  socket.on(event, fn);
  return { items, stop: () => socket.off(event, fn) };
}
