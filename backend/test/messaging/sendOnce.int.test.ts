import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { fixture } from '../../scripts/study-chat/fixtures.js';
import { verified } from '../../scripts/study-chat/target.js';
import { closeDb, getDb } from '../../src/data/db.js';
import { addUserToChannel, removeUserFromChannelUnlessBanned } from '../../src/messaging/members.js';
import { deleteMessage, getMessage } from '../../src/messaging/messages.js';
import { postMessageOnce } from '../../src/messaging/sendOnce.js';
import { startRealtime, waitFor } from '../helpers/realtimeServer.js';

const f = fixture();
const db = getDb();
const root = { userId: f.ids[0]!, channelUrl: f.private, message: 'Study together' };

beforeAll(async () => {
  await verified(async connection => {
    await connection.query('SELECT message_id FROM messenger_send_receipts LIMIT 0');
  });
});

afterAll(closeDb);

it('commits concurrent retries once, including highlights and thread count', async () => {
  const key = randomUUID();
  const message = 'Concurrent ' + key;
  const send = () => postMessageOnce(db, { ...root, message, highlights: ['first', 'second'] }, key);
  const results = await Promise.all([send(), send()]);
  const id = results[0].message.message_id;
  expect(id).toMatch(/^\d+$/);
  expect(results[1].message.message_id).toBe(id);
  expect(results.filter(row => row.inserted)).toHaveLength(1);
  expect(await db.selectFrom('messenger_messages').select('message_id')
    .where('channel_url', '=', f.private).where('message', '=', message).execute())
    .toEqual([{ message_id: id }]);
  expect(await db.selectFrom('messenger_highlights').select('text')
    .where('message_id', '=', id).orderBy('ordinal').execute())
    .toEqual([{ text: 'first' }, { text: 'second' }]);

  const reply = { ...root, userId: f.ids[1]!, parentMessageId: id, message: 'Reply' };
  const replyKey = randomUUID();
  await postMessageOnce(db, reply, replyKey);
  await postMessageOnce(db, reply, replyKey);
  expect((await getMessage(db, f.private, id))?.thread_info?.reply_count).toBe(1);
});

it('rejects changed payloads and accepts reordered link properties', async () => {
  const key = randomUUID();
  const link = { type: 'fax', target: 'page', aux: '1' };
  const params = { ...root, link, highlights: ['one'], data: '{}', customType: 'verse' };
  const first = await postMessageOnce(db, params, key);
  expect(JSON.parse(first.message.data)).toEqual({ links: { fax: 'page.1' }, highlights: ['one'] });
  expect(await postMessageOnce(db, { ...params, link: { aux: '1', target: 'page', type: 'fax' } }, key))
    .toEqual({ ...first, inserted: false });
  for (const change of [
    { message: 'other' }, { link: { ...link, aux: '2' } }, { highlights: ['two'] },
    { customType: 'other' }, { data: '{"mentionedUserIds":["a"]}' }, { parentMessageId: first.message.message_id },
  ]) {
    await expect(postMessageOnce(db, { ...params, ...change }, key)).rejects.toThrow(/different payload/);
  }
});

it('scopes receipts by sender and channel even for simultaneous sends', async () => {
  const key = randomUUID();
  const results = await Promise.all([root, { ...root, userId: f.ids[1]! }, { ...root, channelUrl: f.open }]
    .map(params => postMessageOnce(db, params, key)));
  expect(new Set(results.map(r => r.message.message_id)).size).toBe(3);
  expect(results.every(r => r.inserted)).toBe(true);
});

it('rolls back both the reservation and the message if inserting highlights fails', async () => {
  const key = randomUUID();
  const params = { ...root, message: 'Rollback' };
  await expect(postMessageOnce(db, { ...params, highlights: JSON.parse('[null]') }, key))
    .rejects.toMatchObject({ code: 'ER_BAD_NULL_ERROR' });
  expect((await sql`SELECT message_id FROM messenger_send_receipts WHERE client_message_id = ${key}`.execute(db)).rows).toEqual([]);
  expect(await db.selectFrom('messenger_messages').select('message_id')
    .where('channel_url', '=', f.private).where('message', '=', params.message).execute()).toEqual([]);
  expect((await postMessageOnce(db, params, key)).inserted).toBe(true);
});

it.each(['soft', 'hard'])('never replaces a %s deleted result', async mode => {
  const key = randomUUID();
  const { message } = await postMessageOnce(db, root, key);
  if (mode === 'soft') await deleteMessage(db, f.private, message.message_id);
  else await db.deleteFrom('messenger_messages').where('message_id', '=', message.message_id).execute();
  await expect(postMessageOnce(db, root, key)).rejects.toThrow(/unavailable/);
});

it('keeps unkeyed sends independent', async () => {
  const first = await postMessageOnce(db, root);
  const second = await postMessageOnce(db, root);
  expect(first.inserted && second.inserted).toBe(true);
  expect(first.message.message_id).not.toBe(second.message.message_id);
});

it('recovers an unacknowledged socket send and denies replay after removal', async () => {
  const userId = f.ids[1]!;
  const channelUrl = f.public;
  const server = await startRealtime({ users: { [userId]: { token: 'local', channels: [channelUrl] } } });
  try {
    const socket = await server.connectReady(userId);
    const payload = { channelUrl, message: 'Lost acknowledgement', clientMessageId: randomUUID() };
    const received = waitFor<{ message_id: string }>(socket, 'message_received');
    socket.emit('send_message', payload);
    const original = await received;
    const retry = () => socket.timeout(2000).emitWithAck('send_message', payload);
    expect(await retry()).toEqual({ success: true, message: original });
    await db.deleteFrom('messenger_members').where('channel_url', '=', channelUrl).where('user_id', '=', userId).execute();
    expect(await retry()).toEqual({ success: false, error: expect.any(String) });
  } finally {
    await server.close();
  }
});

it('denies a private retry and new send when removal commits during channel lock contention', async () => {
  const userId = f.ids[1]!;
  const channelUrl = f.private;
  const server = await startRealtime({ users: { [userId]: { token: 'local', channels: [channelUrl] } } });
  try {
    const socket = await server.connectReady(userId);
    const send = (clientMessageId: string) => socket.timeout(5000).emitWithAck('send_message', {
      channelUrl, clientMessageId, message: 'Private send under contention',
    });
    const key = randomUUID();
    expect(await send(key)).toMatchObject({ success: true });
    const pending = await db.transaction().execute(async trx => {
      await trx.selectFrom('messenger_channels').select('channel_url')
        .where('channel_url', '=', channelUrl).forUpdate().executeTakeFirstOrThrow();
      const requests = [send(key), send(randomUUID())];
      await vi.waitFor(async () => {
        const waiting = await sql`
          SELECT ID FROM information_schema.PROCESSLIST
          WHERE ID <> CONNECTION_ID() AND INFO LIKE '%messenger_channels%for update%'
            AND INFO LIKE ${'%' + channelUrl + '%'}
        `.execute(trx);
        expect(waiting.rows).toHaveLength(2);
      }, { timeout: 2500, interval: 20 });
      expect(await removeUserFromChannelUnlessBanned(trx, channelUrl, userId)).toBe(true);
      return requests;
    });
    const denied = { success: false, error: 'root posts are restricted to group members' };
    expect(await Promise.all(pending)).toEqual([denied, denied]);
    expect(await db.selectFrom('messenger_messages').select('message_id')
      .where('channel_url', '=', channelUrl).where('message', '=', 'Private send under contention')
      .execute()).toHaveLength(1);
  } finally {
    await server.close();
    await addUserToChannel(db, channelUrl, userId);
  }
});
