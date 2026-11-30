/**
 * leaderboard resolver: site admins (messenger metadata.isAdmin) and bots stay
 * off both boards. ClickUp 86cw784g0.
 *
 * Unit test: the db is a fake query builder returning fixed rows, and the two
 * messenger lookups (getUsers, getPublicUserIds) are mocked, so no database.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { UserDTO } from '../../src/messaging/dto.js';

// Config validation runs on import of the resolver's dependency graph.
process.env.MYSQL_HOST ||= 'test';
process.env.MYSQL_USER ||= 'test';
process.env.MYSQL_PASSWORD ||= 'test';
process.env.SANDBOX ||= '1';

const dtos: UserDTO[] = [];
vi.mock('../../src/messaging/users.js', async (orig) => ({
  ...(await orig<object>()),
  getUsers: vi.fn(async () => dtos),
}));
vi.mock('../../src/messaging/members.js', async (orig) => ({
  ...(await orig<object>()),
  getPublicUserIds: vi.fn(async (_db: unknown, ids: string[]) => new Set(ids)),
}));

const { communityResolvers, isSiteAdmin } = await import('../../src/graphql/resolvers/community.js');
const { md5 } = await import('../../src/auth/identity.js');

const now = Math.floor(Date.now() / 1000);

/** Minimal chainable stand-in for ctx.db: rows by table, every builder call returns itself. */
function fakeDb(rowsByTable: Record<string, unknown[]>) {
  return {
    selectFrom(table: string) {
      const q = {
        select: () => q,
        where: () => q,
        orderBy: () => q,
        limit: () => q,
        execute: async () => rowsByTable[table] ?? [],
      };
      return q;
    },
  };
}

const dto = (user: string, over: Partial<UserDTO> = {}): UserDTO => ({
  user_id: md5(user),
  nickname: user,
  profile_url: '',
  metadata: {},
  is_online: false,
  last_seen_at: null,
  is_bot: false,
  ...over,
});

const ranked = (user: string, complete: number) => ({ user, complete, finished: null, last_active: now });

async function runLeaderboard(db: ReturnType<typeof fakeDb>) {
  const resolver = (communityResolvers.Query as Record<string, (...a: unknown[]) => unknown>)['leaderboard'];
  return (await resolver({}, {}, { db })) as {
    currentProgress: Array<{ nickname: string; user_id: string }>;
    recentFinishers: Array<{ nickname: string; user_id: string }>;
  };
}

describe('isSiteAdmin', () => {
  test('true for metadata.isAdmin true / "true", false otherwise', () => {
    expect(isSiteAdmin(dto('a', { metadata: { isAdmin: true } }))).toBe(true);
    expect(isSiteAdmin(dto('a', { metadata: { isAdmin: 'true' } }))).toBe(true);
    expect(isSiteAdmin(dto('a', { metadata: { isAdmin: 'false' } }))).toBe(false);
    expect(isSiteAdmin(dto('a', { metadata: { isAdmin: false } }))).toBe(false);
    expect(isSiteAdmin(dto('a', { metadata: null }))).toBe(false);
    expect(isSiteAdmin(null)).toBe(false);
  });
});

describe('leaderboard', () => {
  beforeEach(() => {
    dtos.length = 0;
    dtos.push(
      dto('reader1'),
      dto('reader2'),
      dto('staffer', { metadata: { isAdmin: true } }),
      dto('botty', { is_bot: true }),
      dto('notadmin', { metadata: { isAdmin: 'false' } }),
    );
  });

  test('admins and bots are absent from currentProgress; readers keep their order', async () => {
    const db = fakeDb({
      bom_user: [
        ranked('staffer', 100),
        ranked('botty', 99),
        ranked('reader1', 80),
        ranked('notadmin', 70),
        ranked('reader2', 50),
      ],
    });
    const { currentProgress } = await runLeaderboard(db);
    expect(currentProgress.map((u) => u.user_id)).toEqual([md5('reader1'), md5('notadmin'), md5('reader2')]);
  });

  test('admins and bots are absent from recentFinishers', async () => {
    const db = fakeDb({
      bom_log: [
        { user: 'staffer', timestamp: now },
        { user: 'reader2', timestamp: now - 1 },
        { user: 'botty', timestamp: now - 2 },
        { user: 'reader1', timestamp: now - 3 },
      ],
    });
    const { recentFinishers } = await runLeaderboard(db);
    expect(recentFinishers.map((u) => u.user_id)).toEqual([md5('reader2'), md5('reader1')]);
  });

  test('an admin at the top does not cost a reader a top-50 place', async () => {
    const readers = Array.from({ length: 50 }, (_, i) => `r${i}`);
    dtos.push(...readers.map((r) => dto(r)));
    const db = fakeDb({
      bom_user: [ranked('staffer', 100), ...readers.map((r, i) => ranked(r, 99 - i))],
    });
    const { currentProgress } = await runLeaderboard(db);
    expect(currentProgress).toHaveLength(50);
    expect(currentProgress.map((u) => u.user_id)).not.toContain(md5('staffer'));
    expect(currentProgress[49].user_id).toBe(md5('r49'));
  });

  test('recentFinishers stays capped at 10 after dropping admins', async () => {
    const log = Array.from({ length: 12 }, (_, i) => ({ user: i === 0 ? 'staffer' : `f${i}`, timestamp: now - i }));
    dtos.push(...log.slice(1).map((l) => dto(l.user)));
    const { recentFinishers } = await runLeaderboard(fakeDb({ bom_log: log }));
    expect(recentFinishers).toHaveLength(10);
    expect(recentFinishers.map((u) => u.user_id)).not.toContain(md5('staffer'));
  });
});
