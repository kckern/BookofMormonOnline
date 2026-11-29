/**
 * Phase 3 write path for clients that still send only `link` / `highlights`:
 * the server derives anchor + content_refs, so the new model fills for humans.
 * Writes throwaway rows (test_lr_*) and removes them; skips without write access.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Kysely, MysqlDialect, type MysqlDialectConfig } from 'kysely';
import { createPool } from 'mysql2';
import { nanoid } from 'nanoid';
import type { DB } from '../../codegen/db.js';
import { postMessage, updateMessage } from '../../src/messaging/messages.js';

function buildWriteDb(): Kysely<DB> {
  const pool = createPool({
    host: process.env['MYSQL_HOST'] ?? '127.0.0.1',
    port: Number(process.env['MYSQL_PORT'] ?? 3306),
    database: process.env['MYSQL_DB'] ?? 'bom_prd',
    user: process.env['MYSQL_WRITE_USER'] ?? process.env['MYSQL_USER'] ?? 'root',
    password: process.env['MYSQL_WRITE_PASSWORD'] ?? process.env['MYSQL_PASSWORD'] ?? '',
    connectionLimit: 5,
  });
  return new Kysely<DB>({ dialect: new MysqlDialect({ pool: pool as unknown as MysqlDialectConfig['pool'] }) });
}

let db: Kysely<DB>;
let canWrite = false;
const userIds: string[] = [];
const channelUrls: string[] = [];
const messageIds: string[] = [];

beforeAll(async () => {
  db = buildWriteDb();
  try {
    const probe = `test_lr_probe_${nanoid(8)}`;
    await db.insertInto('messenger_users').values({ user_id: probe, nickname: 'p' }).execute();
    await db.deleteFrom('messenger_users').where('user_id', '=', probe).execute();
    canWrite = true;
  } catch {
    console.warn('\n⚠  BLOCKED: no DB write access — legacy-refs write tests will skip');
  }
});

async function cleanup(): Promise<void> {
  if (!canWrite) return;
  if (messageIds.length) {
    await db.deleteFrom('messenger_highlights').where('message_id', 'in', messageIds).execute();
    await db.deleteFrom('messenger_messages').where('message_id', 'in', messageIds).execute();
  }
  if (channelUrls.length) {
    await db.deleteFrom('messenger_members').where('channel_url', 'in', channelUrls).execute();
    await db.deleteFrom('messenger_channels').where('channel_url', 'in', channelUrls).execute();
  }
  if (userIds.length) await db.deleteFrom('messenger_users').where('user_id', 'in', userIds).execute();
  messageIds.length = channelUrls.length = userIds.length = 0;
}
afterEach(cleanup);
afterAll(async () => { await cleanup(); await db.destroy(); });

function itWrite(name: string, fn: () => Promise<void>) {
  it(name, async () => {
    if (!canWrite) { console.warn(`  ↳ SKIPPED (no write access): ${name}`); return; }
    await fn();
  });
}

async function setup() {
  const user = `test_lr_${nanoid(10)}`;
  userIds.push(user);
  await db.insertInto('messenger_users').values({ user_id: user, nickname: 'Writer' }).execute();
  const ch = `test_lr_${nanoid(10)}`;
  channelUrls.push(ch);
  await db.insertInto('messenger_channels').values({ channel_url: ch, name: 'LR', custom_type: 'private' }).execute();
  await db.insertInto('messenger_members').values({ channel_url: ch, user_id: user, role: 'member', state: 'joined' }).execute();
  return { user, ch };
}
const row = (id: string) =>
  db.selectFrom('messenger_messages').select(['anchor', 'content_refs']).where('message_id', '=', id).executeTakeFirstOrThrow();
const refsOf = (r: { content_refs: unknown }) => (typeof r.content_refs === 'string' ? JSON.parse(r.content_refs) : r.content_refs) as any[];

describe('postMessage fills content_refs for legacy-shaped posts', () => {
  itWrite('a text link on a real page lifts to a verse ref and anchors the page slug', async () => {
    const { user, ch } = await setup();
    const real = await db
      .selectFrom('bom_slug')
      .innerJoin('bom_text', 'bom_text.page', 'bom_slug.link')
      .select(['bom_slug.slug as slug', 'bom_text.link as ordinal'])
      .where('bom_slug.type', '=', 'PG')
      .where('bom_text.min_verse_id', 'is not', null)
      .limit(1)
      .executeTakeFirstOrThrow();
    const m = await postMessage(db, {
      channelUrl: ch, userId: user, message: 'worth reading', customType: real.slug,
      link: { type: 'text', target: String(real.ordinal) },
    });
    messageIds.push(m.message_id);
    const r = await row(m.message_id);
    expect(r.anchor).toBe(real.slug);
    const refs = refsOf(r);
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({ type: 'verse', slug: real.slug, ordinal: Number(real.ordinal), role: 'subject' });
    expect(refs[0].id).toBeGreaterThan(0);
  });

  itWrite('highlights become highlight refs, and editing them refreshes content_refs', async () => {
    const { user, ch } = await setup();
    const m = await postMessage(db, {
      channelUrl: ch, userId: user, message: '•', customType: 'some-page',
      link: { type: 'com', target: '5' }, highlights: ['alpha'],
    });
    messageIds.push(m.message_id);
    expect(refsOf(await row(m.message_id)).map((x) => x.type)).toEqual(['commentary', 'highlight']);

    await updateMessage(db, ch, m.message_id, { highlights: ['alpha', 'beta'] });
    const refs = refsOf(await row(m.message_id));
    expect(refs.filter((x) => x.type === 'highlight').map((x) => x.span.text)).toEqual(['alpha', 'beta']);
  });

  itWrite('clearing every highlight drops the highlight refs but keeps the link ref', async () => {
    const { user, ch } = await setup();
    const m = await postMessage(db, {
      channelUrl: ch, userId: user, message: 'note', customType: 'some-page',
      link: { type: 'com', target: '5' }, highlights: ['alpha'],
    });
    messageIds.push(m.message_id);
    await updateMessage(db, ch, m.message_id, { highlights: [] });
    expect(refsOf(await row(m.message_id)).map((x) => x.type)).toEqual(['commentary']);
  });

  itWrite('a post that supplies its own references keeps them (bots are untouched)', async () => {
    const { user, ch } = await setup();
    const own = [{ type: 'verse', id: 31103, role: 'subject' }];
    const m = await postMessage(db, { channelUrl: ch, userId: user, message: 'bot words', anchor: 'lehites', references: own as any });
    messageIds.push(m.message_id);
    expect(refsOf(await row(m.message_id))).toEqual(own);
    // an edit that carries no link must not wipe the explicit references
    await updateMessage(db, ch, m.message_id, { highlights: [] });
    expect(refsOf(await row(m.message_id))).toEqual(own);
  });

  itWrite('a plain comment writes no refs', async () => {
    const { user, ch } = await setup();
    const m = await postMessage(db, { channelUrl: ch, userId: user, message: 'just a comment' });
    messageIds.push(m.message_id);
    const r = await row(m.message_id);
    expect(r.anchor).toBeNull();
    expect(r.content_refs).toBeNull();
  });
});
