import { afterAll, expect, it } from 'vitest';
import { fixture, rootIds, seedRoots } from '../../scripts/study-chat/fixtures.js';
import { closeDb, getDb } from '../../src/data/db.js';
import { deleteMessage, getMessage, getMessages, getThread } from '../../src/messaging/messages.js';

const db = getDb();
const f = fixture();
afterAll(closeDb);

it('pages through tied roots exactly once, even across a soft-deleted cursor', async () => {
  const ids = await seedRoots(f.solo, 66);
  await db.updateTable('messenger_messages').set({ parent_message_id: ids[1]! })
    .where('message_id', '=', ids[0]!).execute();
  const expected = await rootIds(f.solo);
  expect(expected).toHaveLength(65);
  const first = await getMessages(db, f.solo);
  expect(first.map(row => row.message_id)).toEqual(expected.slice(0, 30));
  const cursor = first[29]!.message_id;
  expect(await deleteMessage(db, f.solo, cursor)).toBe(true);
  expect(await getMessage(db, f.solo, cursor)).toBeNull();
  const second = await getMessages(db, f.solo, { before: cursor });
  expect(second.map(row => row.message_id)).toEqual(expected.slice(30, 60));
  const last = await getMessages(db, f.solo, { before: second[29]!.message_id });
  expect(last.map(row => row.message_id)).toEqual(expected.slice(60));
  expect((await getMessages(db, f.solo)).map(row => row.message_id)).not.toContain(cursor);
});

it('rejects unknown and foreign cursors', async () => {
  const [foreign] = await seedRoots(f.public, 1);
  await seedRoots(f.open, 1);
  for (const before of [foreign, 'missing']) {
    expect(await getMessages(db, f.open, { before })).toEqual([]);
  }
});

it('sorts numeric ids of different lengths within a timestamp', async () => {
  const channel = f.open;
  const [a, b] = await seedRoots(channel, 2);
  for (const [original, id] of [[a!, '999999999'], [b!, '1000000000']] as const) {
    await db.updateTable('messenger_messages').set({ message_id: id })
      .where('message_id', '=', original).execute();
  }
  const ids = (await getMessages(db, channel)).map(row => row.message_id);
  expect(ids).toEqual(expect.arrayContaining(['1000000000', '999999999']));
  expect(ids.indexOf('1000000000')).toBeLessThan(ids.indexOf('999999999'));
  expect((await getMessages(db, channel, { before: '1000000000' }))
    .map(row => row.message_id)).toContain('999999999');
});

it('excludes deleted replies from counts, repliers and reply ids', async () => {
  const [parent, reply, removed] = await seedRoots(f.public, 3);
  const [foreign] = await seedRoots(f.private, 1);
  await db.updateTable('messenger_messages').set({ parent_message_id: parent! })
    .where('message_id', 'in', [reply!, removed!, foreign!]).execute();
  await deleteMessage(db, f.public, removed!);
  const info = (await getMessage(db, f.public, parent!))?.thread_info;
  expect(info).toMatchObject({ reply_count: 1, reply_ids: [reply] });
  expect((await getThread(db, parent!)).map(row => row.message_id)).toEqual([reply]);
  await deleteMessage(db, f.public, reply!);
  expect((await getMessage(db, f.public, parent!))?.thread_info).toBeNull();
  expect(await getThread(db, parent!)).toEqual([]);
});
