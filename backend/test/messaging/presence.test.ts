import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getRedis } from '../../src/config/redis.js';
import { closeConnection, isOnline, onlineUserIds, openConnection, renewConnection } from '../../src/messaging/presence.js';

vi.mock('../../src/config/redis.js', () => ({ getRedis: vi.fn() }));
const write = vi.hoisted(() => vi.fn());
vi.mock('../../src/data/db.js', () => ({
  getDb: () => ({
    updateTable: (table: string) => ({
      set: (fields: unknown) => ({
        where: (column: string, op: string, id: string) => ({
          execute: () => write(table, fields, column, op, id),
        }),
      }),
    }),
  }),
}));

function redisDouble() {
  const sets = new Map<string, Map<string, number>>();
  const set = (key: string) => {
    if (!sets.has(key)) sets.set(key, new Map());
    return sets.get(key)!;
  };
  return {
    multi() {
      const commands: (() => unknown)[] = [];
      return {
        zRemRangeByScore(key: string, min: number, max: number) {
          commands.push(() => {
            for (const [id, score] of set(key)) if (score >= min && score <= max) set(key).delete(id);
          });
          return this;
        },
        zCard(key: string) {
          commands.push(() => set(key).size);
          return this;
        },
        zAdd(key: string, member: { score: number; value: string }, options?: { condition: string }) {
          commands.push(() => {
            const exists = set(key).has(member.value);
            if (exists || options?.condition !== 'XX') set(key).set(member.value, member.score);
            return exists || options?.condition === 'XX' ? 0 : 1;
          });
          return this;
        },
        zRem(key: string, value: string) {
          commands.push(() => Number(set(key).delete(value)));
          return this;
        },
        zRange(key: string, start: number, end: number) {
          commands.push(() => [...set(key).keys()].slice(start, end === -1 ? undefined : end + 1));
          return this;
        },
        expire() {
          commands.push(() => 1);
          return this;
        },
        exec: async () => commands.map(run => run()),
      };
    },
  };
}

describe.each(['memory', 'redis'])('%s presence', backend => {
  const user = 'reader';
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-29T00:00:00Z'));
    vi.mocked(getRedis).mockResolvedValue(backend === 'redis' ? redisDouble() : null);
    write.mockClear();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('ignores unknown closes and keeps simultaneous users independent', async () => {
    expect(await onlineUserIds()).toEqual([]);
    expect(await closeConnection('unknown', 'ghost')).toBe(false);
    expect(write).not.toHaveBeenCalled();
    await openConnection(user, 'a');
    await openConnection('other', 'b');
    expect((await onlineUserIds()).sort()).toEqual(['other', user]);
    await closeConnection(user, 'a');
    expect(await isOnline('other')).toBe(true);
    expect(await onlineUserIds()).toEqual(['other']);
    await closeConnection('other', 'b');
  });

  it('counts each socket once and updates last seen only on the last close', async () => {
    expect(await isOnline(user)).toBe(false);
    expect(await Promise.all(['a', 'a', 'b'].map(id => openConnection(user, id)))).toEqual([true, false, false]);
    expect(await onlineUserIds()).toEqual([user]);
    expect(await closeConnection(user, 'a')).toBe(false);
    expect(await closeConnection(user, 'a')).toBe(false);
    await renewConnection(user, 'a');
    expect(await isOnline(user)).toBe(true);
    expect(write).not.toHaveBeenCalled();
    expect(await closeConnection(user, 'b')).toBe(true);
    expect(await closeConnection(user, 'b')).toBe(false);
    await renewConnection(user, 'b');
    expect(await isOnline(user)).toBe(false);
    expect(await onlineUserIds()).toEqual([]);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith('messenger_users', { last_seen_at: new Date() }, 'user_id', '=', user);
  });

  it('expires sockets independently after 90 seconds and rejects late renewals', async () => {
    await openConnection(user, 'a');
    await openConnection(user, 'b');
    await openConnection('other', 'c');
    vi.advanceTimersByTime(30_000);
    await renewConnection(user, 'b');
    vi.advanceTimersByTime(59_999);
    expect(await isOnline('other')).toBe(true);
    vi.advanceTimersByTime(1);
    await renewConnection(user, 'a');
    await renewConnection('other', 'c');
    expect(await isOnline('other')).toBe(false);
    expect(await onlineUserIds()).toEqual([user]);
    expect(await closeConnection(user, 'b')).toBe(true);
    expect(await closeConnection('other', 'c')).toBe(false);
    expect(await openConnection('other', 'new')).toBe(true);
    expect(await closeConnection('other', 'new')).toBe(true);
  });
});
