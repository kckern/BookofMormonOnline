import { lstatSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { createClient } from 'redis';
import { afterAll, expect, it, vi } from 'vitest';
import { fixture } from '../../scripts/study-chat/fixtures.js';
import { verified } from '../../scripts/study-chat/target.js';
import { getRedis } from '../../src/config/redis.js';
import { closeDb, getDb } from '../../src/data/db.js';
import { closeConnection, isOnline, onlineUserIds, openConnection, renewConnection } from '../../src/messaging/presence.js';

vi.mock('../../src/config/redis.js', () => ({ getRedis: vi.fn() }));

const path = process.env.STUDY_REDIS_SOCKET ?? '';
const isolated = process.env.STUDY_CHAT_TEST === '1' && process.env.STUDY_LOCAL_ONLY === '1';
afterAll(closeDb);

async function checkPresence(backend: 'memory' | 'redis') {
  await verified(async () => {
    const id = fixture().ids[1]!;
    const key = 'presence:sockets:' + id;
    const redis = backend === 'redis' ? createClient({ socket: { path, reconnectStrategy: false }, database: 15 }) : null;
    if (redis) {
      expect(isAbsolute(path)).toBe(true);
      const socket = lstatSync(path);
      expect(socket.isSocket() && socket.uid === process.getuid!() && !(socket.mode & 0o077)).toBe(true);
      await redis.connect();
    }
    vi.mocked(getRedis).mockResolvedValue(redis);
    const db = getDb();
    const lastSeen = async () => (await db.selectFrom('messenger_users').select('last_seen_at')
      .where('user_id', '=', id).executeTakeFirstOrThrow()).last_seen_at;
    let disposable = false;
    try {
      if (redis) {
        expect(await redis.dbSize()).toBe(0);
        disposable = true;
      }
      await db.updateTable('messenger_users').set({ last_seen_at: null }).where('user_id', '=', id).execute();
      expect(await openConnection(id, 'first')).toBe(true);
      expect(await openConnection(id, 'last')).toBe(false);
      expect(await onlineUserIds()).toEqual([id]);
      const score = await redis?.zScore(key, 'last');
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.advanceTimersByTime(30_000);
      await renewConnection(id, 'last');
      if (redis) {
        expect(score).toBeTypeOf('number');
        expect(await redis.zScore(key, 'last')).toBeGreaterThanOrEqual(score! + 30_000);
        expect(await redis.ttl(key)).toBeGreaterThan(0);
      }
      vi.useRealTimers();
      expect(await closeConnection(id, 'first')).toBe(false);
      await renewConnection(id, 'first');
      expect(await lastSeen()).toBeNull();
      expect(await isOnline(id)).toBe(true);
      const before = Date.now();
      expect(await closeConnection(id, 'last')).toBe(true);
      expect(await closeConnection(id, 'last')).toBe(false);
      expect(await isOnline(id)).toBe(false);
      expect(await onlineUserIds()).toEqual([]);
      const seen = await lastSeen();
      expect(seen?.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(seen?.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
      if (redis) expect(await redis.dbSize()).toBe(0);
    } finally {
      vi.useRealTimers();
      if (redis && disposable) {
        try {
          await redis.del(key);
          await redis.zRem('presence:active-sockets', ['first', 'last'].map(socket => JSON.stringify([id, socket])));
        } finally {
          redis.destroy();
        }
      } else redis?.destroy();
    }
  });
}

it.runIf(isolated)('persists final departure with memory', () => checkPresence('memory'));
it.runIf(isolated && !!path)('persists final departure with private Redis', () => checkPresence('redis'));
