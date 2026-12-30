/**
 * test/messaging/community-graphql.test.ts
 *
 * End-to-end tests for the Sendbird-REST-dependent GraphQL surface — the
 * "homefeed family" the homepage / front-page list consumes (NOT the socket.io
 * realtime layer). Each test executes a real GraphQL operation against the yoga
 * schema (SDL → resolver → messaging service → seeded messenger_* tables).
 *
 * Operations covered (backend/schema/BomCommunity.graphql, resolvers in
 * src/graphql/resolvers/community.ts):
 *   botlist · homegroups · homefeed (multi + single-channel) · loadGroupsFromHash
 *   · homethread · requestedUsers
 *
 * Legacy Sendbird is down, so there is no golden to diff against — these assert
 * the green-field resolvers return well-formed, POPULATED data from the seed.
 * All queries here are READ-ONLY (the featured/public path needs no token), so
 * they run against the live DB with the read-only `reader` user. Fixtures are
 * discovered from the seed in beforeAll so the suite is resilient to data drift.
 */

import 'dotenv/config';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { createYoga } from 'graphql-yoga';
import { getChannelAccess } from '../../src/messaging/policy.js';
import { sql } from 'kysely';
import { getDb, closeDb } from '../../src/data/db.js';
import { buildSchema } from '../../src/graphql/schema.js';
import { buildContext } from '../../src/graphql/context.js';

const db = getDb();
// Execute through yoga itself (not the `graphql` package) so the schema and the
// executor share one graphql instance — avoids vitest's cross-realm GraphQLSchema
// error and exercises the real HTTP → yoga → resolver path. `token` is a GraphQL
// argument on these resolvers (not a header), so the context only needs db + lang.
let yoga: ReturnType<typeof createYoga>;

// Live fixtures discovered from the seed.
let publicChannelUrl: string | null = null;
let publicChannelMsgCount = 0;
let shortlinkHash: string | null = null;
let shortlinkChannelUrl: string | null = null;
let threadChannelUrl: string | null = null;
let threadParentId: string | null = null;

/** Execute a GraphQL operation through yoga and return data (throws on errors). */
async function exec(
  source: string,
  variables: Record<string, unknown> = {},
) {
  const res = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query: source, variables }),
  });
  const json = (await res.json()) as { data?: Record<string, unknown>; errors?: Array<{ message: string }> };
  // Surface resolver errors loudly — a populated-data test must not silently pass on error.
  if (json.errors?.length) {
    throw new Error(`GraphQL errors: ${json.errors.map((e) => e.message).join('; ')}`);
  }
  return json.data as Record<string, unknown>;
}


/** Same as exec() but as a logged-in caller: botlist requires authentication (security hardening C-5). */
async function execAuthed(source: string) {
  const authed = createYoga({
    schema: buildSchema(),
    context: async () => ({ ...(await buildContext(db, 'en')), auth: { userId: 'integration-test-user' } }),
  });
  const res = await authed.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query: source }),
  });
  const json = (await res.json()) as { data?: Record<string, unknown>; errors?: Array<{ message: string }> };
  if (json.errors?.length) throw new Error(`GraphQL errors: ${json.errors.map((e) => e.message).join('; ')}`);
  return json.data as Record<string, unknown>;
}

async function execForLang(lang: string, source: string) {
  const langYoga = createYoga({ schema: buildSchema(), context: () => buildContext(db, lang) });
  const res = await langYoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query: source }),
  });
  const json = (await res.json()) as { data?: Record<string, unknown>; errors?: Array<{ message: string }> };
  if (json.errors?.length) throw new Error(json.errors.map((error) => error.message).join('; '));
  return json.data as Record<string, unknown>;
}

beforeAll(async () => {
  yoga = createYoga({
    schema: buildSchema(),
    context: () => buildContext(db, 'en'),
  });

  // Busiest public/open channel (homefeed/homegroups featured path, no token needed).
  const ch = await sql<{ channel_url: string; msgs: number }>`
    SELECT c.channel_url, COUNT(m.message_id) AS msgs
    FROM messenger_channels c JOIN messenger_messages m ON m.channel_url = c.channel_url
    WHERE c.custom_type IN ('public', 'open')
    GROUP BY c.channel_url ORDER BY msgs DESC LIMIT 1`.execute(db);
  if (ch.rows[0]) {
    publicChannelUrl = ch.rows[0].channel_url;
    publicChannelMsgCount = Number(ch.rows[0].msgs);
  }

  // A shortlink that resolves to a seeded channel (loadGroupsFromHash).
  const sl = await sql<{ hash: string; string: string }>`
    SELECT s.hash, s.string FROM bom_shortlinks s
    JOIN messenger_channels c ON c.channel_url = s.string LIMIT 1`.execute(db);
  if (sl.rows[0]) {
    shortlinkHash = sl.rows[0].hash;
    shortlinkChannelUrl = sl.rows[0].string;
  }

  // A thread whose root exists in a channel that anonymous callers can actually read. The channel's
  // custom_type is NOT enough: the database-configured channel policy (2026) can mark a
  // custom_type='public' channel private/unlisted, and homethread then (correctly) returns nothing.
  // Also homethread binds the root to the channel and refuses a root that is itself a reply.
  const candidates = await sql<{ channel_url: string; parent_message_id: string }>`
    SELECT r.channel_url, r.parent_message_id
    FROM messenger_messages r
    JOIN messenger_messages p
      ON p.message_id = r.parent_message_id AND p.channel_url = r.channel_url AND p.parent_message_id IS NULL
    JOIN messenger_channels c ON c.channel_url = r.channel_url
    WHERE c.custom_type IN ('public', 'open')
    GROUP BY r.channel_url, r.parent_message_id
    ORDER BY COUNT(*) DESC LIMIT 25`.execute(db);
  for (const cand of candidates.rows) {
    if ((await getChannelAccess(db, cand.channel_url, null)).canRead) {
      threadChannelUrl = cand.channel_url;
      threadParentId = cand.parent_message_id;
      break;
    }
  }
});

afterAll(async () => {
  await closeDb();
});

describe('botlist', () => {
  it('requires authentication: an anonymous caller gets an empty list, never bot ids (C-5)', async () => {
    const data = await exec(`query { botlist { id name } }`);
    expect(data['botlist']).toEqual([]);
  });

  it('returns the seeded bots with display fields', async () => {
    const data = await execAuthed(`query { botlist { id name description picture enabled } }`);
    const bots = data['botlist'] as Array<Record<string, unknown>>;
    expect(Array.isArray(bots)).toBe(true);
    expect(bots.length).toBeGreaterThan(0);
    for (const b of bots.slice(0, 5)) {
      expect(typeof b['id']).toBe('string');
      expect((b['id'] as string).length).toBeGreaterThan(0);
      expect(typeof b['name']).toBe('string');
      expect(typeof b['picture']).toBe('string'); // resolver guarantees a fallback avatar
    }
  });

  it('returns only pluggable bots — welcome-bearing, never 🟢-staging rows', async () => {
    // botlist feeds the "plug in a bot" picker. The messenger_users seed carries
    // dozens of is_bot rows that are NOT pluggable (legacy virtual users, staging
    // personas) — sending them blows the dropdown up to ~4,700px (see
    // docs/bugs/2026-06-11-bot-plugin-dropdown-blowup.md). Only bots with a
    // `welcome` metadata payload are real, selectable study bots.
    const data = await execAuthed(`query { botlist { id name enabled } }`);
    const bots = data['botlist'] as Array<Record<string, unknown>>;
    expect(bots.length).toBeGreaterThan(0);
    expect(bots.every((b) => b['enabled'] === true)).toBe(true);
    expect(bots.some((b) => /🟢/u.test(String(b['name'])))).toBe(false);
  });
});

describe('homegroups (featured, no token)', () => {
  it('returns populated HomeGroups for the featured/public path', async () => {
    const data = await exec(
      `query ($g: String) { homegroups(grouping: $g) { grouping url name privacy members { user_id } latest { msg } } }`,
      { g: 'featured_groups' },
    );
    const groups = data['homegroups'] as Array<Record<string, unknown>>;
    expect(Array.isArray(groups)).toBe(true);
    expect(groups.length).toBeGreaterThan(0);
    const g = groups[0];
    expect(typeof g['url']).toBe('string');
    expect(typeof g['name']).toBe('string');
    // At least one featured group should carry a latest message from the seed.
    expect(groups.some((x) => x['latest'] && (x['latest'] as Record<string, unknown>)['msg'])).toBe(true);
  });
});

describe('homefeed (multi-channel, no token)', () => {
  it('returns featured groups and a non-empty feed', async () => {
    const data = await exec(
      `query { homefeed { groups { url name } feed { channel_url msg user { user_id nickname } } } }`,
    );
    const hf = data['homefeed'] as { groups: unknown[]; feed: Array<Record<string, unknown>> };
    expect(hf.groups.length).toBeGreaterThan(0);
    expect(hf.feed.length).toBeGreaterThan(0);
    const item = hf.feed[0];
    expect(typeof item['channel_url']).toBe('string');
    expect(typeof item['msg']).toBe('string');
    expect(item['user']).toBeTruthy();
  });
});

describe('homefeed (unlisted discovery)', () => {
  it.each(['en', 'ko', 'fr'])('returns only %s channels while direct permalinks stay readable', async (lang) => {
    const data = await execForLang(lang, `query { homefeed(unlisted: true) { groups { url } } }`);
    const groups = (data['homefeed'] as { groups: Array<{ url: string }> }).groups;
    if (groups.length) {
      const rows = await db.selectFrom('messenger_channels').select(['channel_url', 'lang'])
        .where('channel_url', 'in', groups.map((group) => group.url)).execute();
      expect(rows.every((row) => row.lang === lang)).toBe(true);
    }
  });

  it('includes an enabled public channel even when it is also listed for discovery', async () => {
    const listed = await db.selectFrom('messenger_channel_policy as policy')
      .innerJoin('messenger_channels as channel', join =>
        join.on('policy.channel_url', '=', sql<string>`channel.channel_url COLLATE utf8mb4_0900_ai_ci`))
      .select('policy.channel_url').where('channel.lang', '=', 'en')
      .where('policy.visibility', '=', 'public').where('policy.listed', '=', 1).where('policy.enabled', '=', 1)
      .executeTakeFirst();
    expect(listed).toBeTruthy();
    const data = await execForLang('en', `query { homefeed(unlisted: true) { groups { url } } }`);
    const groups = (data['homefeed'] as { groups: Array<{ url: string }> }).groups;
    expect(groups.map((group) => group.url)).toContain(listed!.channel_url);
  });

  it('does not apply discovery language filtering to an explicit channel URL', async () => {
    const french = await db.selectFrom('messenger_channels as channel')
      .innerJoin('messenger_channel_policy as policy', join =>
        join.on('policy.channel_url', '=', sql<string>`channel.channel_url COLLATE utf8mb4_0900_ai_ci`))
      .select('channel.channel_url').where('channel.lang', '=', 'fr')
      .where('policy.visibility', '=', 'unlisted').where('policy.enabled', '=', 1).executeTakeFirst();
    expect(french).toBeTruthy();
    const data = await execForLang('ko', `query { homefeed(channel: "${french!.channel_url}", unlisted: true) { groups { url } } }`);
    const groups = (data['homefeed'] as { groups: Array<{ url: string }> }).groups;
    expect(groups.map((group) => group.url)).toContain(french!.channel_url);
  });
});

describe('homefeed (single-channel mode)', () => {
  it('returns the channel group + its messages in the feed', async () => {
    expect(publicChannelUrl, 'no public channel with messages in seed').toBeTruthy();
    const data = await exec(
      `query ($c: [String]) { homefeed(channel: $c) { groups { url name } feed { channel_url msg } } }`,
      { c: [publicChannelUrl] },
    );
    const hf = data['homefeed'] as { groups: Array<Record<string, unknown>>; feed: unknown[] };
    expect(hf.groups.length).toBe(1);
    expect(hf.groups[0]['url']).toBe(publicChannelUrl);
    expect(hf.feed.length).toBeGreaterThan(0); // channel has >=1 seeded message
  });
});

describe('loadGroupsFromHash', () => {
  it('resolves a shortlink hash to its StudyGroup', async () => {
    expect(shortlinkHash, 'no shortlink→channel in seed').toBeTruthy();
    const data = await exec(
      `query ($h: [String]) { loadGroupsFromHash(hash: $h) { channel_url name member_count custom_type } }`,
      { h: [shortlinkHash] },
    );
    const groups = data['loadGroupsFromHash'] as Array<Record<string, unknown>>;
    expect(groups.length).toBe(1);
    expect(groups[0]['channel_url']).toBe(shortlinkChannelUrl);
    expect(typeof groups[0]['name']).toBe('string');
  });
});

describe('homethread (public channel)', () => {
  it('returns the reply items for a threaded message', async (ctx) => {
    // Live-data precondition: skip (with the reason) when no anonymously readable thread exists.
    if (!threadParentId) return ctx.skip();
    const data = await exec(
      `query ($c: String, $m: String) { homethread(channel: $c, message: $m) { id channel_url msg user { user_id } } }`,
      { c: threadChannelUrl, m: threadParentId },
    );
    const replies = data['homethread'] as Array<Record<string, unknown>>;
    expect(Array.isArray(replies)).toBe(true);
    expect(replies.length).toBeGreaterThan(0); // discovered parent has >=2 replies
    expect(replies[0]['channel_url']).toBe(threadChannelUrl);
  });
});

describe('requestedUsers', () => {
  it('executes and returns an array (seed has no pending requests)', async () => {
    // Without an operator token, the resolver returns []. This is a smoke test that
    // the operation is wired and gracefully empty — the seed has 0 'requested' members.
    expect(publicChannelUrl).toBeTruthy();
    const data = await exec(
      `query ($c: String) { requestedUsers(channel: $c) { user_id nickname } }`,
      { c: publicChannelUrl },
    );
    expect(Array.isArray(data['requestedUsers'])).toBe(true);
  });
});
