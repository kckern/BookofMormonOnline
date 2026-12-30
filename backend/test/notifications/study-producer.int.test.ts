/**
 * Write-DB integration test for study notifications (spec 2026-11-30 §6 items 1-2).
 * Runs against the real DB with MYSQL_WRITE_USER (falls back to MYSQL_USER) and SANDBOX=0
 * semantics (a plain Kysely, no sandbox dialect). SKIPPED on the read-only dev host
 * (bom_dev_ro). Run before enabling the flag, with the admin login through the tunnel.
 */
import 'dotenv/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getNotifications, getUnreadNotificationCount, pushNotificationForEvent, pushNotificationToUser } from '../../src/messaging/notifications.js';
import { nanoid } from 'nanoid';
import { Kysely, MysqlDialect, type MysqlDialectConfig } from 'kysely';
import { createPool } from 'mysql2';
import type { DB } from '../../codegen/db.js';
import { md5 } from '../../src/auth/identity.js';
import { produceStudyNotifications, resetStudyMemo } from '../../src/notifications/study.js';
import { dbCanWrite } from '../helpers/dbWritable.js';

function buildWriteDb(): Kysely<DB> {
  return new Kysely<DB>({
    dialect: new MysqlDialect({
      pool: createPool({
        host: process.env['MYSQL_HOST'] ?? '127.0.0.1',
        port: Number(process.env['MYSQL_PORT'] ?? 3306),
        database: process.env['MYSQL_DB'] ?? 'bom_prd',
        user: process.env['MYSQL_WRITE_USER'] ?? process.env['MYSQL_USER'] ?? 'root',
        password: process.env['MYSQL_WRITE_PASSWORD'] ?? process.env['MYSQL_PASSWORD'] ?? '',
        connectionLimit: 3,
      }) as unknown as MysqlDialectConfig['pool'],
    }),
  });
}

const tag = nanoid(6).toLowerCase();
const names = { ann: `t_study_ann_${tag}`, bo: `t_study_bo_${tag}`, fay: `t_study_fay_${tag}` };
const ids = { ann: md5(names.ann), bo: md5(names.bo), fay: md5(names.fay), bot: `t_study_bot_${tag}` };
const PRIVATE = `t_study_priv_${tag}`;
const OPEN = `t_study_open_${tag}`;
const allUsers = [ids.ann, ids.bo, ids.fay, ids.bot];
const emit = vi.hoisted(() => vi.fn());
vi.mock('../../src/realtime/RealtimeBus.js', () => ({ getBus: () => ({ emit }) }));
beforeEach(() => { emit.mockClear(); });
const root = nanoid(11);
const reply = nanoid(11);

let db: Kysely<DB>;
let canWrite = false;

beforeAll(async () => {
  db = buildWriteDb();
  canWrite = await dbCanWrite(db);
  if (!canWrite) { console.warn('\n⚠  SKIPPED: DB is read-only for the current user'); return; }
  const share = JSON.stringify({ studyAlerts: { share: true } });
  await db.insertInto('messenger_users').values([
    { user_id: ids.ann, nickname: 'Ann', metadata: share },
    { user_id: ids.bo, nickname: 'Bo' },
    { user_id: ids.fay, nickname: 'Fay' },
    { user_id: ids.bot, nickname: 'Bot', is_bot: 1 },
  ]).execute();
  await db.insertInto('messenger_channels').values([
    { channel_url: PRIVATE, name: 'Study test private', custom_type: 'private' },
    { channel_url: OPEN, name: 'Study test open', custom_type: 'open' },
  ]).execute();
  await db.insertInto('messenger_members').values([
    { channel_url: PRIVATE, user_id: ids.ann, state: 'joined' },
    { channel_url: PRIVATE, user_id: ids.bo, state: 'joined' },
    { channel_url: PRIVATE, user_id: ids.bot, state: 'joined' },
    { channel_url: OPEN, user_id: ids.ann, state: 'joined' },
    { channel_url: OPEN, user_id: ids.fay, state: 'joined' },
  ]).execute();
});

afterAll(async () => {
  if (canWrite) {
    await db.deleteFrom('messenger_reactions').where('message_id', '=', root).execute();
    await db.deleteFrom('messenger_messages').where('channel_url', '=', PRIVATE).execute();
    await db.deleteFrom('messenger_channel_policy').where('channel_url', '=', PRIVATE).execute();
    await db.deleteFrom('bom_notification').where('user_id', 'in', allUsers).execute();
    await db.deleteFrom('messenger_members').where('channel_url', 'in', [PRIVATE, OPEN]).execute();
    await db.deleteFrom('messenger_channels').where('channel_url', 'in', [PRIVATE, OPEN]).execute();
    await db.deleteFrom('messenger_users').where('user_id', 'in', allUsers).execute();
  }
  await db?.destroy();
});

const rows = () => db.selectFrom('bom_notification').select(['user_id', 'type', 'dedupe_key'])
  .where('user_id', 'in', allUsers).where('type', '=', 'study').execute();

describe('study producer (write DB)', () => {
  it('flag off writes nothing', async ({ skip }) => {
    if (!canWrite) skip();
    resetStudyMemo();
    await produceStudyNotifications(db, { username: names.ann, blockSlug: 'x/1', enabled: false });
    expect(await rows()).toEqual([]);
    expect(emit).not.toHaveBeenCalled();
  });

  it('one row per eligible co-member; no row for the open group, bots or self; none on a second run', async ({ skip }) => {
    if (!canWrite) skip();
    resetStudyMemo();
    const now = new Date();
    await produceStudyNotifications(db, { username: names.ann, blockSlug: 'x/1', now, enabled: true });
    const first = await rows();
    expect(first.map((r) => r.user_id)).toEqual([ids.bo]);
    expect(first[0]!.dedupe_key).toBe(`study:${ids.ann}:${now.toISOString().slice(0, 10)}`);
    // Second block the same day, even with the memo cleared (another process): the unique key holds.
    resetStudyMemo();
    await produceStudyNotifications(db, { username: names.ann, blockSlug: 'x/2', now, enabled: true });
    expect(await rows()).toHaveLength(1);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('notification_received', 'user:' + ids.bo,
      expect.objectContaining({ type: 'study', id: first[0]!.dedupe_key, channel_url: PRIVATE }));
  });
});

describe('private notification audience', () => {
  const send = (userId: string, type: 'invite' | 'mention' | 'direct_message', key: string) =>
    pushNotificationToUser(db, {
      userId, type, actorId: ids.ann, dedupeKey: type + ':' + key, channelUrl: PRIVATE,
      messageId: type === 'invite' ? null : reply, text: type,
    });
  const activity = async (key: string) => {
    await send(ids.bo, 'mention', key);
    await pushNotificationForEvent(db, { type: 'reply', actorId: ids.ann, targetMessageId: root, sourceMessageId: key });
    await pushNotificationForEvent(db, { type: 'reaction', actorId: ids.ann, targetMessageId: root, reactionKey: key });
  };
  const feed = async () => (await getNotifications(db, ids.bo, { all: true })).map(n => n.type).sort();
  const stored = (user: string) => db.selectFrom('bom_notification').select('dedupe_key').where('user_id', '=', user).execute();

  it('rejects an outsider alongside a valid mention before persistence and personal delivery', async ({ skip }) => {
    if (!canWrite) skip();
    await Promise.all([send(ids.bo, 'mention', 'valid'), send(ids.fay, 'mention', 'outsider')]);
    expect(await stored(ids.fay)).toEqual([]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('notification_received', 'user:' + ids.bo, expect.objectContaining({ type: 'mention' }));
  });

  it('rechecks derived and durable activity after removal, invitation and ban', async ({ skip }) => {
    if (!canWrite) skip();
    await db.insertInto('messenger_messages').values([
      { message_id: root, channel_url: PRIVATE, user_id: ids.bo, message: 'root' },
      { message_id: reply, channel_url: PRIVATE, user_id: ids.ann, message: 'child', parent_message_id: root },
    ]).execute();
    await db.insertInto('messenger_reactions').values({ message_id: root, user_id: ids.ann, reaction_key: reply }).execute();
    resetStudyMemo();
    await produceStudyNotifications(db, { username: names.ann, blockSlug: 'lehites/1', enabled: true });
    emit.mockClear();
    await activity(reply);
    expect(emit).toHaveBeenCalledTimes(3);
    expect(await feed()).toEqual(expect.arrayContaining(['mention', 'reaction', 'reply', 'study']));
    await db.deleteFrom('messenger_members').where('channel_url', '=', PRIVATE).where('user_id', '=', ids.bo).execute();
    for (const state of ['removed', 'invited', 'banned'] as const) {
      if (state !== 'removed') {
        await db.insertInto('messenger_members').values({ channel_url: PRIVATE, user_id: ids.bo, state })
          .onDuplicateKeyUpdate({ state }).execute();
      }
      if (state === 'invited') {
        emit.mockClear();
        await send(ids.bo, 'invite', PRIVATE);
        expect(emit).toHaveBeenCalledTimes(1);
      }
      emit.mockClear();
      const before = await stored(ids.bo);
      await activity(state);
      resetStudyMemo();
      expect((await produceStudyNotifications(db, { username: names.ann, blockSlug: 'lehites/1', enabled: true })).status).toBe('no-recipients');
      expect(emit).not.toHaveBeenCalled();
      expect(await stored(ids.bo)).toEqual(before);
      expect(await feed()).toEqual(state === 'invited' ? ['invite'] : []);
      expect(await getUnreadNotificationCount(db, ids.bo)).toBe(state === 'invited' ? 1 : 0);
    }
  });

  it('keeps authorized unlisted readers and joined DM participants', async ({ skip }) => {
    if (!canWrite) skip();
    await db.insertInto('messenger_channel_policy').values({
      channel_url: PRIVATE, visibility: 'unlisted', membership_policy: 'fixed', enabled: 1, listed: 0,
    }).execute();
    await send(ids.fay, 'mention', 'audience');
    expect(emit).toHaveBeenCalledWith('notification_received', 'user:' + ids.fay, expect.objectContaining({ type: 'mention' }));
    expect((await getNotifications(db, ids.fay)).some(n => n.id === 'mention:audience')).toBe(true);
    await db.deleteFrom('messenger_channel_policy').where('channel_url', '=', PRIVATE).execute();
    await db.updateTable('messenger_channels').set({ custom_type: 'DM' }).where('channel_url', '=', PRIVATE).execute();
    await db.insertInto('messenger_members').values({ channel_url: PRIVATE, user_id: ids.bo, state: 'joined' })
      .onDuplicateKeyUpdate({ state: 'joined' }).execute();
    await send(ids.bo, 'direct_message', 'dm');
    expect(emit).toHaveBeenCalledWith('notification_received', 'user:' + ids.bo, expect.objectContaining({ type: 'direct_message' }));
    expect(await feed()).toContain('direct_message');
  });
});
