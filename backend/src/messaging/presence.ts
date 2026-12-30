import { getRedis } from '../config/redis.js';
import { getDb } from '../data/db.js';

const TTL_SECONDS = 90;
const SOCKET_INDEX = 'presence:active-sockets';
const connections = new Map<string, Map<string, number>>();
const socketKey = (userId: string) => `presence:sockets:${userId}`;

function liveSockets(userId: string, now: number) {
  const sockets = connections.get(userId);
  if (!sockets) return;
  for (const [id, expires] of sockets) {
    if (expires <= now) sockets.delete(id);
  }
  if (sockets.size) return sockets;
  connections.delete(userId);
}

async function update(userId: string, socketId: string, action: 'open' | 'renew' | 'close'): Promise<boolean> {
  const redis = await getRedis();
  const now = Date.now();
  const score = now + TTL_SECONDS * 1000;
  if (!redis) {
    const sockets = liveSockets(userId, now);
    if (action === 'close') {
      if (!sockets?.delete(socketId) || sockets.size) return false;
      connections.delete(userId);
      return true;
    }
    if (action === 'renew' && !sockets?.has(socketId)) return false;
    connections.set(userId, (sockets ?? new Map()).set(socketId, score));
    return !sockets;
  }

  const key = socketKey(userId);
  const entry = JSON.stringify([userId, socketId]);
  const tx = redis.multi()
    .zRemRangeByScore(key, 0, now)
    .zRemRangeByScore(SOCKET_INDEX, 0, now)
    .zCard(key);
  if (action === 'close') {
    const [, , count, removed] = await tx.zRem(key, socketId).zRem(SOCKET_INDEX, entry).exec();
    return count === 1 && removed === 1;
  }
  const options = action === 'renew' ? { condition: 'XX' } : {};
  const [, , count, added] = await tx
    .zAdd(key, { score, value: socketId }, options)
    .zAdd(SOCKET_INDEX, { score, value: entry }, options)
    .expire(key, TTL_SECONDS)
    .expire(SOCKET_INDEX, TTL_SECONDS)
    .exec();
  return count === 0 && added === 1;
}

export async function openConnection(userId: string, socketId: string): Promise<boolean> {
  return update(userId, socketId, 'open');
}

export async function renewConnection(userId: string, socketId: string): Promise<void> {
  await update(userId, socketId, 'renew');
}

export async function closeConnection(userId: string, socketId: string): Promise<boolean> {
  if (!await update(userId, socketId, 'close')) return false;
  try {
    await getDb().updateTable('messenger_users')
      .set({ last_seen_at: new Date() })
      .where('user_id', '=', userId)
      .execute();
  } catch (err) {
    console.error('[presence] last seen write error:', err);
  }
  return true;
}

export async function isOnline(userId: string): Promise<boolean> {
  const redis = await getRedis();
  if (!redis) return !!liveSockets(userId, Date.now());
  try {
    const key = socketKey(userId);
    const [, count] = await redis.multi().zRemRangeByScore(key, 0, Date.now()).zCard(key).exec();
    return count > 0;
  } catch (err) {
    console.error('[presence] isOnline error:', err);
    return false;
  }
}

export async function onlineUserIds(): Promise<string[]> {
  const redis = await getRedis();
  const now = Date.now();
  if (!redis) return [...connections.keys()].filter(id => liveSockets(id, now));
  try {
    const [, entries] = await redis.multi()
      .zRemRangeByScore(SOCKET_INDEX, 0, now)
      .zRange(SOCKET_INDEX, 0, -1)
      .exec();
    return [...new Set<string>(entries.map((entry: string) => JSON.parse(entry)[0]))];
  } catch (err) {
    console.error('[presence] onlineUserIds error:', err);
    return [];
  }
}
