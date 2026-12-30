import { afterAll, expect, it } from 'vitest';
import { createServer } from 'node:http';
import { io as connectSocket } from 'socket.io-client';
import { initRealtime } from '../../src/realtime/server.js';
import { createYoga } from 'graphql-yoga';
import { fixture, rootIds, seedRoots } from '../../scripts/study-chat/fixtures.js';
import { closeDb, getDb } from '../../src/data/db.js';
import { buildSchema } from '../../src/graphql/schema.js';
import { stripEmptyDeep } from '../../src/compat/responseFilter.js';
import { getUserMetadata, updateUserMetadata } from '../../src/messaging/users.js';
import { getNotifications, markNotificationRead, markAllNotificationsRead } from '../../src/messaging/notifications.js';
import { startRealtime, waitFor } from '../helpers/realtimeServer.js';
import { register } from '../../src/realtime/handlers/action.js';
import { addBotToChannel, removeBotFromChannel } from '../../src/messaging/bots/registry.js';
import { addUserToChannel } from '../../src/messaging/members.js';
import { studyAlertsResolvers } from '../../src/graphql/resolvers/studyAlerts.js';

const db = getDb();
const f = fixture();
const actor = f.ids[0]!;
const viewer = f.ids[1]!;
const prefs = { share: true, mutedGroups: [f.solo] };
const privateMeta = {
  activeGroup: f.solo, activeCall: f.solo, bookmark: JSON.stringify({ channel: f.solo }), studyAlerts: prefs, notificationsRead: ['secret'],
  notificationsReadAt: 1, summary: '{"completed":12}', privateExtra: f.solo,
};
const setMeta = (data: unknown) => db.updateTable('messenger_users').set({ metadata: JSON.stringify(data) })
  .where('user_id', '=', actor).execute();
const schema = buildSchema();
async function query(source: string, index = 0) {
  const yoga = createYoga({
    schema, context: () => ({ db, auth: { userId: f.users[index] } }),
    plugins: [{ onExecutionResult({ result }) {
      if ('data' in result) stripEmptyDeep(result.data);
    } }],
  });
  const res = await yoga.fetch('http://localhost/graphql', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: source }),
  });
  const result = await res.json();
  expect(result.errors).toBeUndefined();
  return result.data;
}
afterAll(closeDb);

it('binds the verified session to the exact persisted messenger identity', async () => {
  const server = createServer();
  const io = await initRealtime(server, { wireRedis: false, getUserChannelUrls: async () => [] });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing local port');
  const login = (userId: string) => new Promise<boolean>((resolve, reject) => {
    const socket = connectSocket('http://127.0.0.1:' + address.port, {
      path: '/messenger', transports: ['websocket'], reconnection: false, forceNew: true,
      auth: { userId, token: process.env.MESSENGER_TEST_TOKEN },
    });
    socket.once('connect', () => { socket.disconnect(); resolve(true); });
    socket.once('connect_error', error => {
      socket.disconnect();
      if (error.message === 'unauthorized') resolve(false);
      else reject(error);
    });
  });
  try {
    expect(await login(actor)).toBe(true);
    expect(await login(actor.toUpperCase() === actor ? actor + ' ' : actor.toUpperCase())).toBe(false);
  } finally {
    await io.close();
  }
});

it('lets an authorized inviter retrieve a pending private invitation without repeating the insert', async () => {
  const invitee = f.ids[2]!;
  const invite = async (id: string, index = 0) => (await query(
    `mutation { messengerInviteMembers(channelUrl: "${f.private}", userIds: ["${id}"]) }`, index
  )).messengerInviteMembers;
  try {
    expect(await invite(invitee)).toBe(true);
    expect(await invite(invitee, 2)).toBe(false);
    expect(await invite(viewer)).toBe(false);
    expect(await invite(invitee)).toBe(true);
    const rows = await db.selectFrom('messenger_members').select('state')
      .where('channel_url', '=', f.private).where('user_id', '=', invitee).execute();
    expect(rows).toEqual([{ state: 'invited' }]);
  } finally {
    await db.deleteFrom('messenger_members').where('channel_url', '=', f.private)
      .where('user_id', '=', invitee).where('state', '=', 'invited').execute();
  }
});

it('filters empty roots and thread collections from a successful response', async () => {
  const [parent] = await seedRoots(f.private, 1);
  const oldest = (await rootIds(f.private)).at(-1);
  expect(await query(`{ messengerMessages(channelUrl: "${f.private}", before: "${oldest}") { message_id }
    messengerThreadMessages(parentMessageId: "${parent}") { message_id } }`)).toEqual({});
});

it('limits metadata on shared user lookups, members and message authors, preserving self access', async () => {
  await setMeta(privateMeta);
  const [id] = await seedRoots(f.open, 1);
  const data = await query(`{
    messengerUser(userId: "${actor}") { metadata }
    messengerUsers(userIds: ["${actor}"]) { metadata }
    messengerMessages(channelUrl: "${f.open}") { message_id user { metadata } }
    messengerChannel(channelUrl: "${f.open}") { members { user_id metadata } }
  }`, 1);
  const safe = { summary: privateMeta.summary };
  expect.soft(data.messengerUser.metadata).toEqual(safe);
  expect.soft(data.messengerUsers[0].metadata).toEqual(safe);
  expect.soft(data.messengerMessages.find((row: { message_id: string }) => row.message_id === id).user.metadata).toEqual(safe);
  expect.soft(JSON.stringify(data)).not.toContain(f.solo);
  expect((await query('{ messengerUser { metadata } }')).messengerUser.metadata).toEqual(privateMeta);
  await updateUserMetadata(db, actor, { activeGroup: f.private });
  expect((await query(`{ messengerUser(userId: "${actor}") { metadata } }`, 1)).messengerUser.metadata)
    .toEqual({ ...safe, activeGroup: f.private });
  const bookmark = JSON.stringify({ channel: f.private, slug: 'page' });
  await updateUserMetadata(db, actor, { bookmark });
  expect((await query(`{ messengerUser(userId: "${actor}") { metadata } }`, 1)).messengerUser.metadata)
    .toEqual({ ...safe, activeGroup: f.private, bookmark });
  const rosters = await query(`{
    messengerChannel(channelUrl: "${f.private}") { members { user_id metadata } }
    messengerMyChannels { channel_url members { user_id metadata } }
  }`, 1);
  const member = (group: { members: { user_id: string; metadata: unknown }[] }) =>
    group.members.find(item => item.user_id === actor)?.metadata;
  expect(member(rosters.messengerChannel)).toEqual({ ...safe, activeGroup: f.private });
  for (const url of [f.open, f.public, f.private]) {
    const group = rosters.messengerMyChannels.find((row: { channel_url: string }) => row.channel_url === url);
    expect(member(group)).toEqual(url === f.private ? { ...safe, activeGroup: f.private } : safe);
  }
  expect(JSON.stringify(rosters)).not.toContain(f.solo);
});

it('rejects general GraphQL and socket consent updates', async () => {
  await setMeta(privateMeta);
  const patch = { studyAlerts: { share: false } };
  const data = await query(`mutation { messengerUpdateUserMetadata(metadata: ${JSON.stringify(JSON.stringify(patch))}) }`);
  expect.soft(data.messengerUpdateUserMetadata).toBe(false);
  await setMeta(privateMeta);
  const handlers = new Map();
  register({ data: { user: { userId: actor } }, on: (name: string, fn: unknown) => handlers.set(name, fn) } as never, {} as never);
  await handlers.get('update_state')(patch);
  expect((await getUserMetadata(db, actor))?.studyAlerts).toEqual(prefs);
});

it('keeps consent, activity and read state through concurrent updates', async () => {
  await setMeta(privateMeta);
  const optOut = studyAlertsResolvers.Mutation!.setStudyAlertPreferences as unknown as
    (root: null, args: { share: boolean }, ctx: unknown) => Promise<unknown>;
  await Promise.all([
    optOut(null, { share: false }, { db, auth: { userId: f.users[0] } }),
    updateUserMetadata(db, actor, { activeGroup: f.open }),
    markAllNotificationsRead(db, actor),
  ]);
  expect(await getUserMetadata(db, actor)).toMatchObject({
    activeGroup: f.open, studyAlerts: { share: false, mutedGroups: [f.solo] }, notificationsRead: [],
  });
});

it('sanitizes historical notification actors and reads every folded event beyond the cap', async () => {
  const rows = [0, 1, 2, 3, 3].map((days, i) => ({
    user_id: viewer, type: 'study', dedupe_key: 'fold-' + i, actor_id: actor,
    created_at: new Date(Date.now() - days * 86400000),
    payload: JSON.stringify({ text: 'Study', channel_url: f.private, actor: { user_id: actor, metadata: privateMeta } }),
  }));
  await db.insertInto('bom_notification').values(rows).execute();
  const all = () => getNotifications(db, viewer, { all: true });
  const item = (await all()).find(row => row.member_ids.includes('fold-4'))!;
  expect(item.member_ids).toHaveLength(2);
  expect.soft(JSON.stringify(item)).not.toContain(f.solo);
  await markNotificationRead(db, viewer, item.id);
  expect((await all()).find(row => row.id === item.id)?.is_read).toBe(true);
});

it('protects solo admission and human members while permitting ordinary bot operations', async () => {
  expect.soft(await addBotToChannel(db, f.solo, f.bot)).toBe(false);
  await removeBotFromChannel(db, f.solo, f.bot);
  expect.soft(await addUserToChannel(db, f.solo, viewer)).toBe(false);
  expect.soft(await removeBotFromChannel(db, f.public, viewer)).toBe(false);
  expect(await addBotToChannel(db, f.open, f.bot)).toBe(true);
  expect(await removeBotFromChannel(db, f.open, f.bot)).toBe(true);
});

it('protects human and bot live authors and evicts the removed bot from both rooms', async () => {
  await setMeta(privateMeta);
  await db.updateTable('messenger_users').set({ profile_url: '/fixture-avatar.png', metadata: JSON.stringify(privateMeta) })
    .where('user_id', '=', f.bot).execute();
  const h = await startRealtime({
    users: Object.fromEntries([actor, viewer, f.bot].map(id => [id, { token: 'local', channels: id === f.bot ? [] : [f.private] }])),
    readable: () => true,
    overrides: { verifyToken: async id => ({ valid: true, bomUserId: id === f.bot ? null : id }) },
  });
  const manage = async (op: string, id: string, url: string) => {
    const data = await query(`mutation { ${op}(token: "${process.env.MESSENGER_TEST_TOKEN}", bot: "${id}", channel: "${url}") }`);
    return data[op];
  };
  try {
    const reader = await h.connectReady(viewer);
    const human = await h.connectReady(actor);
    const bot = await h.connectReady(f.bot);
    expect(await manage('addBot', f.bot, f.private)).toBe(true);
    expect(await bot.timeout(2000).emitWithAck('subscribe_public_channel', { channelUrl: f.private })).toEqual({ success: true });
    const action = waitFor<{ action: string }>(reader, 'channel_action');
    human.emit('fire_action', { channelUrl: f.private, action: JSON.stringify({
      username: actor, key: 'updateUserSummary', val: privateMeta,
    }) });
    expect.soft(JSON.parse((await action).action).val).toEqual({ summary: privateMeta.summary });
    for (const client of [human, bot]) {
      const received = waitFor<{ user: { is_bot: boolean; metadata: unknown } }>(reader, 'message_received');
      const result = await client.timeout(3000).emitWithAck('send_message', { channelUrl: f.private, message: 'Author test' });
      expect(result.success).toBe(true);
      const message = await received;
      expect(message.user.is_bot).toBe(client === bot);
      expect.soft(message.user.metadata).toEqual({ summary: privateMeta.summary });
    }
    const history = await query(`{ messengerMessages(channelUrl: "${f.private}") { user { metadata is_bot } } }`, 1);
    expect(history.messengerMessages).toEqual(expect.arrayContaining([
      expect.objectContaining({ user: expect.objectContaining({ is_bot: true }) }),
      expect.objectContaining({ user: expect.objectContaining({ is_bot: false }) }),
    ]));
    expect.soft(JSON.stringify(history)).not.toContain(f.solo);
    expect(await manage('removeBot', f.bot, f.private)).toBe(true);
    expect(await h.roomsOf(f.bot)).toEqual(['user:' + f.bot]);
    expect.soft(await manage('addBot', f.bot, f.solo)).toBe(false);
    expect.soft(await manage('removeBot', viewer, f.open)).toBe(false);
  } finally {
    await h.close();
  }
});
