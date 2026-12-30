/**
 * Study-group "started studying" notifications (docs/specs/2026-11-30-studying-notifications.md).
 * Unit: pure recipient resolution, prefs parsing, copy, and the producer + `log` trigger
 * against a scripted stub DB (no MySQL). Write-DB coverage: study-producer.int.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const emits = vi.hoisted(() => [] as Array<{ event: string; room: string; payload: unknown }>);
vi.mock('../../src/realtime/RealtimeBus.js', () => ({
  setIo: () => {},
  getBus: () => ({
    emit: (event: string, room: string, payload: unknown) => { emits.push({ event, room, payload }); },
    joinRoom: () => {},
    leaveRoom: () => {},
  }),
}));
vi.mock('../../src/messaging/users.js', async (orig) => ({
  ...(await orig<object>()),
  getUser: async (_db: unknown, userId: string) => ({ user_id: userId, nickname: 'Ann', profile_url: null }),
}));

import type { StudyAlertPrefs, StudyContext } from '../../src/notifications/study.js';

const { md5 } = await import('../../src/auth/identity.js');
const {
  DEFAULT_STUDY_PREFS, eligibleGroupTypes, isBotRow, produceStudyNotifications, readStudyPrefs,
  resetStudyMemo, studyDedupeKey, studyRecipients, studyText,
} = await import('../../src/notifications/study.js');
const { notifyMany } = await import('../../src/notifications/notify.js');
const { useractivityResolvers } = await import('../../src/graphql/resolvers/useractivity.js');
const { scriptedDb } = await import('../helpers/scriptedDb.js');

const on = (over: Partial<StudyAlertPrefs> = {}): StudyAlertPrefs => ({ ...DEFAULT_STUDY_PREFS, mutedGroups: [], ...over });
const human = (userId: string, channelUrl: string, prefs = on()) => ({ channelUrl, userId, isBot: false, prefs });

function ctx(over: Partial<StudyContext> = {}): StudyContext {
  return {
    actor: { userId: 'ann', isBot: false, prefs: on({ share: true }) },
    groups: [{ channelUrl: 'p1', customType: 'private' }],
    members: [human('ann', 'p1'), human('bo', 'p1')],
    ...over,
  };
}
const ids = (r: Array<{ recipientId: string }>) => r.map((x) => x.recipientId).sort();

describe('readStudyPrefs / isBotRow', () => {
  it('defaults: share off, receive on, nothing muted, not prompted (D2)', () => {
    expect(readStudyPrefs(null)).toEqual({ share: false, receive: true, mutedGroups: [], prompted: false });
    expect(readStudyPrefs('not json')).toEqual(DEFAULT_STUDY_PREFS);
    expect(readStudyPrefs('{"other":1}')).toEqual(DEFAULT_STUDY_PREFS);
  });
  it('reads stored values from a JSON string or object, field by field', () => {
    expect(readStudyPrefs('{"studyAlerts":{"share":true,"mutedGroups":["a","a",3]}}'))
      .toEqual({ share: true, receive: true, mutedGroups: ['a'], prompted: false });
    expect(readStudyPrefs({ studyAlerts: { receive: false, prompted: true } }))
      .toEqual({ share: false, receive: false, mutedGroups: [], prompted: true });
  });
  it('a bot is is_bot=1 or metadata.isBot', () => {
    expect(isBotRow({ is_bot: 1, metadata: null })).toBe(true);
    expect(isBotRow({ is_bot: 0, metadata: '{"isBot":true}' })).toBe(true);
    expect(isBotRow({ is_bot: 0, metadata: '{}' })).toBe(false);
  });
});

describe('eligibleGroupTypes (D1)', () => {
  it('defaults to private only and never allows open', () => {
    expect(eligibleGroupTypes('private')).toEqual(['private']);
    expect(eligibleGroupTypes('private, open ,public,solo,DM')).toEqual(['private', 'public']);
    expect(eligibleGroupTypes('open')).toEqual([]);
  });
});

describe('studyRecipients', () => {
  it('notifies the other joined human members of a private group', () => {
    expect(studyRecipients(ctx())).toEqual([{ recipientId: 'bo', channelUrl: 'p1' }]);
  });
  it('never notifies the actor themselves', () => {
    expect(ids(studyRecipients(ctx({ members: [human('ann', 'p1')] })))).toEqual([]);
  });
  it('nothing when the actor has sharing off (the default)', () => {
    expect(studyRecipients(ctx({ actor: { userId: 'ann', isBot: false, prefs: on() } }))).toEqual([]);
  });
  it('nothing when the actor is a bot', () => {
    expect(studyRecipients(ctx({ actor: { userId: 'ann', isBot: true, prefs: on({ share: true }) } }))).toEqual([]);
  });
  it('bots are never recipients', () => {
    const members = [human('ann', 'p1'), { ...human('bot', 'p1'), isBot: true }];
    expect(studyRecipients(ctx({ members }))).toEqual([]);
  });
  it('open groups are never eligible, even if configured', () => {
    const c = ctx({ groups: [{ channelUrl: 'p1', customType: 'open' }] });
    expect(studyRecipients(c, { groupTypes: ['open', 'private'] })).toEqual([]);
  });
  it('public groups only when D1 allows them', () => {
    const c = ctx({ groups: [{ channelUrl: 'p1', customType: 'public' }] });
    expect(studyRecipients(c, { groupTypes: ['private'] })).toEqual([]);
    expect(ids(studyRecipients(c, { groupTypes: ['private', 'public'] }))).toEqual(['bo']);
  });
  it('DM and solo channels are never eligible', () => {
    for (const t of ['DM', 'solo']) {
      expect(studyRecipients(ctx({ groups: [{ channelUrl: 'p1', customType: t }] }), { groupTypes: ['private', 'public'] })).toEqual([]);
    }
  });
  it('recipients with receive off get nothing', () => {
    expect(studyRecipients(ctx({ members: [human('ann', 'p1'), human('bo', 'p1', on({ receive: false }))] }))).toEqual([]);
  });
  it('a per-group mute silences that group only', () => {
    const members = [
      human('ann', 'p1'), human('ann', 'p2'),
      human('dee', 'p1', on({ mutedGroups: ['p1'] })), human('dee', 'p2', on({ mutedGroups: ['p1'] })),
    ];
    const groups = [{ channelUrl: 'p1', customType: 'private' }, { channelUrl: 'p2', customType: 'private' }];
    expect(studyRecipients(ctx({ groups, members }))).toEqual([{ recipientId: 'dee', channelUrl: 'p2' }]);
    const allMuted = members.map((m) => (m.userId === 'dee' ? { ...m, prefs: on({ mutedGroups: ['p1', 'p2'] }) } : m));
    expect(studyRecipients(ctx({ groups, members: allMuted }))).toEqual([]);
  });
  it('a recipient sharing two groups gets ONE item, attributed to the first group by channel_url', () => {
    const groups = [{ channelUrl: 'zz', customType: 'private' }, { channelUrl: 'aa', customType: 'private' }];
    const members = [human('ann', 'zz'), human('ann', 'aa'), human('bo', 'zz'), human('bo', 'aa')];
    expect(studyRecipients(ctx({ groups, members }))).toEqual([{ recipientId: 'bo', channelUrl: 'aa' }]);
  });
  it('skips groups above the size cap (humans only; bots do not count)', () => {
    const big = [human('ann', 'p1'), ...Array.from({ length: 50 }, (_, i) => human(`u${i}`, 'p1'))];
    expect(studyRecipients(ctx({ members: big }))).toEqual([]); // 51 humans
    const atCap = big.slice(0, 50);
    expect(studyRecipients(ctx({ members: atCap }))).toHaveLength(49);
    const withBots = [...atCap, ...Array.from({ length: 5 }, (_, i) => ({ ...human(`b${i}`, 'p1'), isBot: true }))];
    expect(studyRecipients(ctx({ members: withBots }))).toHaveLength(49);
  });
  it('excludes removed recipients', () => {
    const afterRemoval = ctx({ members: [human('ann', 'p1')] });
    expect(studyRecipients(afterRemoval)).toEqual([]);
  });
  it('ignores a group the actor is not actually joined to', () => {
    expect(studyRecipients(ctx({ members: [human('bo', 'p1')] }))).toEqual([]);
  });
});

describe('copy', () => {
  it('single item text with and without a page title', () => {
    expect(studyText('Ann', 'Alma 32')).toBe('Ann started studying Alma 32');
    expect(studyText('Ann', null)).toBe('Ann started studying');
    expect(studyText('', '  ')).toBe('Someone started studying');
  });
  it('dedupe key is per actor per UTC day', () => {
    expect(studyDedupeKey('abc', '2026-11-30')).toBe('study:abc:2026-11-30');
  });
});

describe('notifyMany', () => {
  beforeEach(() => { emits.length = 0; });
  it('withholds the personal push when access ends during persistence', async () => {
    let joined = true;
    const s = scriptedDb(sql => {
      if (sql.includes('from `messenger_channels` as `c`')) {
        return [{ channel_url: 'p1', custom_type: 'private', state: joined ? 'joined' : 'banned' }];
      }
      if (/^insert/i.test(sql)) joined = false;
      return undefined;
    });
    await notifyMany(s.db, {
      userIds: ['bo'], type: 'mention', actorId: 'ann', dedupeKey: 'mention:1:bo',
      payload: { text: 'mention', channel_url: 'p1', message_id: '1', actor: null },
    });
    expect(s.writes()).toHaveLength(1);
    expect(emits).toHaveLength(0);
  });
  it('writes one row per distinct recipient and keeps going after a failure', async () => {
    let n = 0;
    const s = scriptedDb((sql) => {
      if (sql.includes('from `messenger_channels` as `c`')) return [{ channel_url: 'p1', state: 'joined' }];
      if (/^insert/i.test(sql) && ++n === 1) throw new Error('boom');
      return undefined;
    });
    const res = await notifyMany(s.db, {
      userIds: ['a', 'b', 'b', 'c'], type: 'study', actorId: 'x', dedupeKey: 'study:x:2026-11-30',
      payload: { text: 't', channel_url: 'p1', message_id: null, actor: null },
    });
    expect(res.failed).toBe(1);
    expect(s.writes().filter((w) => /bom_notification/.test(w))).toHaveLength(3);
    expect(emits.map((e) => e.room)).toEqual(['user:b', 'user:c']);
  });
});

// ─── Producer against a scripted DB ───────────────────────────────────────────
const ANN = md5('ann');
const meta = (studyAlerts: Partial<StudyAlertPrefs>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ ...extra, studyAlerts });

function world(opts: { actorMeta?: string; actorIsBot?: number } = {}) {
  return scriptedDb((sql) => {
    if (sql.includes('from `messenger_channels` as `c`')) {
      return ['p1', 'p2'].map(channel_url => ({ channel_url, state: 'joined' }));
    }
    if (/from `messenger_users` where `user_id` = \?/.test(sql)) {
      return [{ user_id: ANN, nickname: 'Ann', is_bot: opts.actorIsBot ?? 0, metadata: opts.actorMeta ?? meta({ share: true }) }];
    }
    if (/inner join `messenger_channels`/.test(sql)) {
      return [{ channel_url: 'p1', custom_type: 'private' }, { channel_url: 'p2', custom_type: 'private' }];
    }
    if (/inner join `messenger_users`/.test(sql)) {
      return [
        { channel_url: 'p1', user_id: ANN, is_bot: 0, metadata: meta({ share: true }) },
        { channel_url: 'p1', user_id: 'bo', is_bot: 0, metadata: null },
        { channel_url: 'p1', user_id: 'cy', is_bot: 0, metadata: meta({ receive: false }) },
        { channel_url: 'p1', user_id: 'dee', is_bot: 0, metadata: meta({ mutedGroups: ['p1'] }) },
        { channel_url: 'p1', user_id: 'bot', is_bot: 1, metadata: null },
        { channel_url: 'p1', user_id: 'eve', is_bot: 0, metadata: '{"isBot":true}' },
        { channel_url: 'p2', user_id: ANN, is_bot: 0, metadata: null },
        { channel_url: 'p2', user_id: 'dee', is_bot: 0, metadata: meta({ mutedGroups: ['p1'] }) },
        { channel_url: 'p2', user_id: 'bo', is_bot: 0, metadata: null },
      ];
    }
    if (/`bom_slug`/.test(sql)) return [{ title: 'Alma 32' }];
    return undefined;
  });
}
const NOW = new Date('2026-11-30T15:00:00Z');
const notifInserts = (s: ReturnType<typeof scriptedDb>) => s.queries.filter((q) => /^insert ignore into `bom_notification`/i.test(q.sql));

describe('produceStudyNotifications', () => {
  beforeEach(() => { emits.length = 0; resetStudyMemo(); });

  it('flag off: a no-op that does not even query', async () => {
    const s = world();
    const r = await produceStudyNotifications(s.db, { username: 'ann', blockSlug: 'alma-32/1', now: NOW, enabled: false });
    expect(r.status).toBe('disabled');
    expect(s.queries).toHaveLength(0);
    expect(emits).toHaveLength(0);
  });

  it('flag on: one row + one socket event per eligible recipient, deduped across groups', async () => {
    const s = world();
    const r = await produceStudyNotifications(s.db, { username: 'ann', blockSlug: 'alma-32/1', now: NOW, enabled: true });
    expect(r.status).toBe('sent');
    const rows = notifInserts(s);
    // bo (p1, first by channel_url) and dee (p2: p1 is muted for her). Not cy (receive off), bots, or Ann.
    expect(rows.map((q) => q.parameters[0]).sort()).toEqual(['bo', 'dee']);
    for (const q of rows) {
      expect(q.parameters).toContain('study');
      expect(q.parameters).toContain(`study:${ANN}:2026-11-30`);
      const payload = JSON.parse(String(q.parameters.find((p) => typeof p === 'string' && p.startsWith('{'))));
      expect(payload).toMatchObject({ text: 'Ann started studying Alma 32', message_id: null });
    }
    const channels = Object.fromEntries(rows.map((q) => [q.parameters[0], JSON.parse(String(q.parameters[4])).channel_url]));
    expect(channels).toEqual({ bo: 'p1', dee: 'p2' });
    expect(emits.map((e) => [e.event, e.room]).sort()).toEqual([
      ['notification_received', 'user:bo'], ['notification_received', 'user:dee'],
    ]);
    expect(emits[0]!.payload).toMatchObject({ type: 'study', id: `study:${ANN}:2026-11-30`, channel_url: expect.any(String) });
  });

  it('the second block the same UTC day is short-circuited by the memo (no queries)', async () => {
    const s = world();
    await produceStudyNotifications(s.db, { username: 'ann', blockSlug: 'alma-32/1', now: NOW, enabled: true });
    const before = s.queries.length;
    emits.length = 0;
    const r = await produceStudyNotifications(s.db, { username: 'ann', blockSlug: 'alma-32/2', now: NOW, enabled: true });
    expect(r.status).toBe('memo');
    expect(s.queries.length).toBe(before);
    expect(emits).toHaveLength(0);
    // Next UTC day runs again.
    const next = await produceStudyNotifications(s.db, { username: 'ann', blockSlug: 'alma-32/2', now: new Date('2026-12-01T00:00:01Z'), enabled: true });
    expect(next.status).toBe('sent');
  });

  it('actor with sharing off: nothing written or emitted, membership never loaded', async () => {
    const s = world({ actorMeta: meta({ share: false }) });
    const r = await produceStudyNotifications(s.db, { username: 'ann', blockSlug: 'x/1', now: NOW, enabled: true });
    expect(r.status).toBe('no-recipients');
    expect(s.queries).toHaveLength(1);
    expect(emits).toHaveLength(0);
  });

  it('bot actor: nothing', async () => {
    const s = world({ actorIsBot: 1 });
    const r = await produceStudyNotifications(s.db, { username: 'ann', blockSlug: 'x/1', now: NOW, enabled: true });
    expect(r.status).toBe('no-recipients');
    expect(notifInserts(s)).toHaveLength(0);
  });

  it('no messenger row: nothing', async () => {
    const s = scriptedDb();
    const r = await produceStudyNotifications(s.db, { username: 'ghost', blockSlug: 'x/1', now: NOW, enabled: true });
    expect(r.status).toBe('no-actor');
    expect(s.writes()).toHaveLength(0);
  });

  it('falls back to "started studying" when the page title cannot be resolved', async () => {
    const miss = scriptedDb((sql) => {
      if (sql.includes('from `messenger_channels` as `c`')) return [{ channel_url: 'p1', state: 'joined' }];
      if (/`bom_slug`/.test(sql)) return [];
      if (/from `messenger_users` where `user_id` = \?/.test(sql)) return [{ user_id: ANN, nickname: 'Ann', is_bot: 0, metadata: meta({ share: true }) }];
      if (/inner join `messenger_channels`/.test(sql)) return [{ channel_url: 'p1', custom_type: 'private' }];
      if (/inner join `messenger_users`/.test(sql)) return [{ channel_url: 'p1', user_id: ANN, is_bot: 0, metadata: null }, { channel_url: 'p1', user_id: 'bo', is_bot: 0, metadata: null }];
      return undefined;
    });
    await produceStudyNotifications(miss.db, { username: 'ann', blockSlug: 'nope/1', now: NOW, enabled: true });
    const [row] = notifInserts(miss);
    expect(JSON.parse(String(row!.parameters[4])).text).toBe('Ann started studying');
  });
});

// ─── The `log` trigger ────────────────────────────────────────────────────────
describe('log mutation trigger', () => {
  const log = useractivityResolvers.Mutation!.log as unknown as (r: unknown, a: unknown, c: unknown) => Promise<{ logged: boolean }>;
  let envSnapshot: boolean;
  beforeEach(async () => {
    emits.length = 0;
    resetStudyMemo();
    const { env } = await import('../../src/config/env.js');
    envSnapshot = env.STUDY_NOTIFICATIONS_ENABLED;
    env.STUDY_NOTIFICATIONS_ENABLED = true; // flag ON for these tests
  });
  afterEach(async () => {
    const { env } = await import('../../src/config/env.js');
    env.STUDY_NOTIFICATIONS_ENABLED = envSnapshot;
  });

  function logCtx(s: ReturnType<typeof scriptedDb>, userRow: unknown) {
    return { db: s.db, sandbox: false, ip: '203.0.113.7', loaders: { userByToken: { load: async () => userRow } } };
  }
  const settle = () => new Promise((r) => setTimeout(r, 25));

  it('an UNKNOWN token (flag on) produces no notification write and no bus emit', async () => {
    const s = world();
    const r = await log(null, { token: 'unknown-token-0123456789', key: 'block', val: 'alma-32/1' }, logCtx(s, null));
    await settle();
    expect(r.logged).toBe(true);
    expect(s.queries.some((q) => /bom_notification|messenger_members/.test(q.sql))).toBe(false);
    expect(emits).toHaveLength(0);
  });

  it('a registered reader logging a block triggers the producer without awaiting it', async () => {
    const s = world();
    await log(null, { token: 't', key: 'block', val: 'alma-32/1' }, logCtx(s, { user: 'ann', finished: 0 }));
    await settle();
    expect(notifInserts(s).length).toBe(2);
  });

  it('non-block keys never trigger', async () => {
    const s = world();
    await log(null, { token: 't', key: 'page', val: 'alma-32' }, logCtx(s, { user: 'ann', finished: 0 }));
    await settle();
    expect(notifInserts(s)).toHaveLength(0);
  });

  it('a producer failure never changes the log response', async () => {
    const s = scriptedDb((sql) => {
      if (/from `messenger_users` where `user_id` = \?/.test(sql)) throw new Error('db down');
      return undefined;
    });
    const r = await log(null, { token: 't', key: 'block', val: 'alma-32/1' }, logCtx(s, { user: 'ann', finished: 0 }));
    await settle();
    expect(r.logged).toBe(true);
  });

  it('flag off: log makes exactly the queries it made before (no producer queries)', async () => {
    const { env } = await import('../../src/config/env.js');
    env.STUDY_NOTIFICATIONS_ENABLED = false;
    const s = world();
    await log(null, { token: 't', key: 'block', val: 'alma-32/1' }, logCtx(s, { user: 'ann', finished: 0 }));
    await settle();
    expect(s.queries.some((q) => /messenger_|bom_notification/.test(q.sql))).toBe(false);
  });
});
