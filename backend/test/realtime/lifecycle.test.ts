/**
 * test/realtime/lifecycle.test.ts
 *
 * Socket lifecycle against the REAL initRealtime() (handshake middleware,
 * connection handler, subscribe/unsubscribe_public_channel, presence, disconnect)
 * started in process by test/helpers/realtimeServer.ts with its I/O stubbed:
 * no DB, no Redis, no MESSENGER_TEST_TOKEN. Runs in the unit project / CI.
 *
 * Covers: handshake auth, join on group switch, leave on unmount/logout,
 * reconnect rejoins rooms, kicked user receives the kick BEFORE eviction (driven
 * through the real messengerRemoveMember / messengerBanMember resolvers), and
 * no handler/socket accumulation across reconnects.
 *
 * Token-gated end-to-end coverage against the dev DB stays in socket.test.ts.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Socket as ClientSocket } from 'socket.io-client';

// ─── Guards: prove the suite never reaches MySQL or Redis ─────────────────────
const touched = vi.hoisted(() => ({ db: 0, redis: 0 }));

vi.mock('../../src/data/db.js', () => ({
  getDb: vi.fn(() => {
    touched.db++;
    throw new Error('lifecycle.test: getDb() must not be called (no DB in unit tests)');
  }),
  closeDb: async () => {},
}));
vi.mock('../../src/config/redis.js', () => ({
  getRedis: async () => {
    touched.redis++;
    return null;
  },
  closeRedis: async () => {},
}));

// Membership store used by the real kick/ban resolvers: the actor is an operator
// and every write "succeeds", so the resolver reaches its emit → leaveRoom tail.
const store = vi.hoisted(() => ({ operatorId: '', calls: [] as string[] }));
vi.mock('../../src/messaging/members.js', async (orig) => ({
  ...(await orig<object>()),
  getChannelMembers: async () => [{ user_id: store.operatorId, role: 'operator', state: 'joined' }],
  removeUserFromChannel: async (_db: unknown, ch: string, u: string) => { store.calls.push(`remove:${ch}:${u}`); return true; },
  removeUserFromChannelUnlessBanned: async () => true,
  banUserFromChannel: async (_db: unknown, ch: string, u: string) => { store.calls.push(`ban:${ch}:${u}`); return true; },
}));

const create = vi.hoisted(() => vi.fn());
vi.mock('../../src/messaging/channels.js', async orig => ({
  ...(await orig<object>()), createChannel: create,
}));

const { startRealtime, waitFor, probe, collect } = await import('../helpers/realtimeServer.js');
type Harness = Awaited<ReturnType<typeof startRealtime>>;
const { channelRoom } = await import('../../src/realtime/rooms.js');
const { getBus } = await import('../../src/realtime/RealtimeBus.js');
const { publicChannelRoom } = await import('../../src/messaging/policy.js');
const { messengerResolvers } = await import('../../src/graphql/resolvers/messenger.js');
const { md5 } = await import('../../src/auth/identity.js');
const { getDb } = await import('../../src/data/db.js');
const messages = await import('../../src/messaging/messages.js');

// ─── Fixture ──────────────────────────────────────────────────────────────────
const ALICE = 'lc-alice';
const BOB = 'lc-bob';
const CAROL = 'lc-carol'; // only ever kicked / banned
const GROUP_A = 'lc-group-a';
const GROUP_B = 'lc-group-b';
const PRIVATE_GROUP = 'lc-private-group'; // not readable by anyone
const DM = 'lc-dm-alice-bob';
const OPERATOR = 'lc-operator-name';

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

let h: Harness;

beforeAll(async () => {
  store.operatorId = md5(OPERATOR);
  h = await startRealtime({
    users: {
      [ALICE]: { token: 'stub-alice', channels: [DM, GROUP_A] },
      [BOB]: { token: 'stub-bob', channels: [DM, GROUP_A] },
      [CAROL]: { token: 'stub-carol', channels: [GROUP_A] },
    },
    readable: (ch) => ch !== PRIVATE_GROUP,
  });
});

afterAll(async () => {
  await h?.close();
  expect(touched.db, 'getDb() was called').toBe(0);
  expect(touched.redis, 'getRedis() was called').toBe(0);
});

/** Disconnect a client and wait until the server has run its disconnect handler. */
async function hangUp(c: ClientSocket, userId: string): Promise<void> {
  const before = h.presence.filter((p) => p.op === 'offline' && p.userId === userId).length;
  c.disconnect();
  const deadline = Date.now() + 2000;
  while (h.presence.filter((p) => p.op === 'offline' && p.userId === userId).length === before) {
    if (Date.now() > deadline) throw new Error('timeout waiting for server disconnect');
    await delay(5);
  }
  await delay(10);
}

it('broadcasts offline only on final departure to current rooms', async () => {
  const original = h.users[ALICE]!.channels;
  h.users[ALICE]!.channels = [GROUP_A];
  const bob = await h.connectReady(BOB);
  getBus().joinRoom(BOB, GROUP_B);
  const events = collect<{ channelUrl: string; isOnline: boolean }>(bob, 'user_presence');
  const rooms = (online: boolean) => events.items.filter(e => e.isOnline === online).map(e => e.channelUrl);
  const firstTab = await h.connectReady(ALICE);
  const lastTab = await h.connectReady(ALICE);
  try {
    h.users[ALICE]!.channels = [GROUP_B];
    getBus().joinRoom(ALICE, GROUP_B);
    getBus().leaveRoom(ALICE, GROUP_A);
    await hangUp(firstTab, ALICE);
    expect.soft(rooms(false)).toEqual([]);
    await hangUp(lastTab, ALICE);
    expect(rooms(true)).toEqual([GROUP_A]);
    expect(rooms(false)).toEqual([GROUP_B]);
  } finally {
    h.users[ALICE]!.channels = original;
    firstTab.close();
    lastTab.close();
    await hangUp(bob, BOB);
  }
});

describe('handshake auth (stubbed verifyToken)', () => {
  it.each([
    ['missing token', { token: null }],
    ['wrong token', { token: 'stub-bob' }],
    ['missing auth', { auth: {} }],
    ['unknown user', { auth: { userId: 'lc-nobody', token: 'stub-alice' } }],
  ])('rejects %s with "unauthorized"', async (_label, opts) => {
    const c = h.connect(ALICE, opts as never);
    const err = await waitFor<Error>(c, 'connect_error');
    expect(err.message).toBe('unauthorized');
    expect(c.connected).toBe(false);
    c.close();
  });

  it('accepts the configured stub token and joins membership + personal rooms', async () => {
    const c = await h.connectReady(ALICE);
    expect(c.connected).toBe(true);
    expect(await h.roomsOf(ALICE)).toEqual([channelRoom(DM), channelRoom(GROUP_A), `user:${ALICE}`].sort());
    expect(h.presence.at(-1)).toEqual({ op: 'online', userId: ALICE });
    await hangUp(c, ALICE);
  });
});

describe('delete_message authorization', () => {
  it.each([
    ['invited', 'private', BOB, false],
    ['requested', 'private', BOB, false],
    ['banned', 'private', BOB, false],
    ['joined', 'private', BOB, true],
    ['invited', 'unlisted', BOB, false],
    ['invited', 'unlisted', ALICE, true],
  ] as const)('%s operator in %s deleting a reply by %s', async (state, visibility, author, allowed) => {
    const client = await h.connectReady(ALICE);
    const db = {
      selectFrom(table: string) {
        const query = {
          select: () => query, selectAll: () => query, where: () => query,
          executeTakeFirst: async () => {
            if (table === 'messenger_channels') return { custom_type: 'private' };
            if (table === 'messenger_members') return { role: 'operator', state };
            if (table !== 'messenger_channel_policy') throw new Error('unexpected query');
            return { visibility, enabled: 1, membership_policy: 'fixed', reply_policy: 'authenticated' };
          },
        };
        return query;
      },
    };
    const lookup = vi.spyOn(messages, 'getMessage').mockImplementation(async (_db, _url, id) =>
      id === 'existing' ? { user: { user_id: author }, parent_message_id: 'root' } as never : null);
    const remove = vi.spyOn(messages, 'deleteMessage').mockResolvedValue(true);
    const send = (messageId: string) => {
      vi.mocked(getDb).mockReturnValueOnce(db as never);
      return client.timeout(2000).emitWithAck('delete_message', { channelUrl: PRIVATE_GROUP, messageId });
    };
    try {
      const result = await send('existing');
      if (allowed) {
        expect(result).toEqual({ success: true });
        expect(remove).toHaveBeenCalledTimes(1);
      } else {
        expect(result.success).toBe(false);
        if (visibility === 'private') {
          expect(await send('missing')).toEqual(result);
          expect(lookup).not.toHaveBeenCalled();
        }
        expect(remove).not.toHaveBeenCalled();
      }
    } finally {
      lookup.mockRestore();
      remove.mockRestore();
      await hangUp(client, ALICE);
    }
  });
});

// ─── Join on group switch ─────────────────────────────────────────────────────
describe('join on group switch', () => {
  it('subscribe_public_channel joins the public room and receives its broadcasts', async () => {
    const c = await h.connectReady(ALICE);
    const ack = await c.emitWithAck('subscribe_public_channel', { channelUrl: GROUP_B });
    expect(ack).toEqual({ success: true });
    expect(await h.roomsOf(ALICE)).toContain(publicChannelRoom(GROUP_B));

    const got = waitFor<{ n: number }>(c, 'lc_probe');
    getBus().emit('lc_probe', publicChannelRoom(GROUP_B), { n: 1 });
    expect((await got).n).toBe(1);
    await hangUp(c, ALICE);
  });

  it('switching groups (unsubscribe old + subscribe new) delivers only the new group', async () => {
    const c = await h.connectReady(ALICE);
    await c.emitWithAck('subscribe_public_channel', { channelUrl: GROUP_A });

    // Switch A → B the way the client does on group change.
    expect(await c.emitWithAck('unsubscribe_public_channel', { channelUrl: GROUP_A })).toEqual({ success: true });
    expect(await c.emitWithAck('subscribe_public_channel', { channelUrl: GROUP_B })).toEqual({ success: true });

    const rooms = await h.roomsOf(ALICE);
    expect(rooms).toContain(publicChannelRoom(GROUP_B));
    expect(rooms).not.toContain(publicChannelRoom(GROUP_A));

    const seen = collect<{ room: string }>(c, 'lc_switch');
    getBus().emit('lc_switch', publicChannelRoom(GROUP_A), { room: 'A' });
    getBus().emit('lc_switch', publicChannelRoom(GROUP_B), { room: 'B' });
    await delay(150);
    seen.stop();
    expect(seen.items).toEqual([{ room: 'B' }]);
    await hangUp(c, ALICE);
  });

  it('refuses to subscribe to a channel the user cannot read', async () => {
    const c = await h.connectReady(ALICE);
    const ack = await c.emitWithAck('subscribe_public_channel', { channelUrl: PRIVATE_GROUP });
    expect(ack).toEqual({ success: false, error: 'channel not readable' });
    expect(await h.roomsOf(ALICE)).not.toContain(publicChannelRoom(PRIVATE_GROUP));
    await hangUp(c, ALICE);
  });

  it('does not rejoin a revoked member after a delayed channel creation response', async () => {
    const reader = await h.connectReady(ALICE);
    const other = await h.connectReady(BOB);
    const loading = Promise.withResolvers<unknown>();
    create.mockReturnValueOnce(loading.promise);
    const mutate = messengerResolvers.Mutation!.messengerCreateChannel as unknown as
      (root: null, args: object, ctx: object) => Promise<unknown>;
    const result = mutate(null, { name: 'new', userIds: [ALICE, BOB] }, { auth: { userId: OPERATOR } });
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    getBus().leaveRoom(ALICE, 'new');
    loading.resolve({ channel_url: 'new' });
    await result;
    expect.soft(await h.roomsOf(ALICE)).not.toContain(channelRoom('new'));
    expect(await h.roomsOf(BOB)).toContain(channelRoom('new'));
    await hangUp(reader, ALICE);
    await hangUp(other, BOB);
  });

  it('Bus.joinRoom mid-session makes a newly joined group live without reconnect', async () => {
    const c = await h.connectReady(ALICE);
    const NEW = 'lc-new-group';
    expect(await probe(c, 'lc_new')).toBe('timeout');
    getBus().emit('lc_new', channelRoom(NEW), { n: 0 });
    expect(await probe(c, 'lc_new')).toBe('timeout');

    getBus().joinRoom(ALICE, NEW);
    expect(await h.roomsOf(ALICE)).toContain(channelRoom(NEW));
    const got = waitFor<{ n: number }>(c, 'lc_new');
    getBus().emit('lc_new', channelRoom(NEW), { n: 1 });
    expect((await got).n).toBe(1);
    await hangUp(c, ALICE);
  });
});

// ─── Leave on unmount / logout ────────────────────────────────────────────────
describe('leave on unmount / logout', () => {
  it('client disconnect empties the user\'s rooms, marks offline and tells other members', async () => {
    const bob = await h.connectReady(BOB);
    const alice = await h.connectReady(ALICE);
    await alice.emitWithAck('subscribe_public_channel', { channelUrl: GROUP_B });
    expect(await h.socketCount(ALICE)).toBe(1);

    const offline = collect<{ channelUrl: string; userId: string; isOnline: boolean }>(bob, 'user_presence');
    await hangUp(alice, ALICE);
    await delay(50);
    offline.stop();

    expect(await h.socketCount(ALICE)).toBe(0);
    expect(await h.roomsOf(ALICE)).toEqual([]);
    expect(h.io.of('/').adapter.rooms.get(publicChannelRoom(GROUP_B))).toBeUndefined();
    expect(h.presence.at(-1)).toEqual({ op: 'offline', userId: ALICE });
    // Bob shares DM + GROUP_A with Alice → one offline event per shared channel.
    expect(offline.items.filter((p) => p.userId === ALICE).sort((a, b) => a.channelUrl.localeCompare(b.channelUrl)))
      .toEqual([DM, GROUP_A].sort().map((channelUrl) => ({ channelUrl, userId: ALICE, isOnline: false })));

    // Room traffic no longer reaches anyone as Alice: Bob's socket is the only member.
    const sockets = await h.io.in(channelRoom(GROUP_A)).fetchSockets();
    expect(sockets.map((s) => (s.data['user'] as { userId: string }).userId)).toEqual([BOB]);
    await hangUp(bob, BOB);
  });
});

// ─── Reconnect rejoins rooms ──────────────────────────────────────────────────
describe('reconnect rejoins rooms', () => {
  it('a fresh connect after logout is back in every membership room and online', async () => {
    const first = await h.connectReady(ALICE);
    await hangUp(first, ALICE);
    expect(await h.roomsOf(ALICE)).toEqual([]);

    const bob = await h.connectReady(BOB);
    const online = waitFor<{ userId: string; isOnline: boolean }>(bob, 'user_presence');
    const second = await h.connectReady(ALICE);
    expect(await h.roomsOf(ALICE)).toEqual([channelRoom(DM), channelRoom(GROUP_A), `user:${ALICE}`].sort());
    expect(await online).toMatchObject({ userId: ALICE, isOnline: true });
    expect(h.presence.at(-1)).toEqual({ op: 'online', userId: ALICE });

    const got = waitFor<{ n: number }>(second, 'lc_after');
    getBus().emit('lc_after', channelRoom(GROUP_A), { n: 7 });
    expect((await got).n).toBe(7);
    await hangUp(second, ALICE);
    await hangUp(bob, BOB);
  });

  it('a transport drop auto-reconnects into membership rooms (public subscriptions must be re-sent)', async () => {
    const c = await h.connectReady(ALICE, {
      client: { reconnection: true, reconnectionDelay: 20, reconnectionDelayMax: 50 },
    });
    await c.emitWithAck('subscribe_public_channel', { channelUrl: GROUP_B });
    const oldId = c.id;

    const reconnected = new Promise<void>((res) => c.io.once('reconnect', () => res()));
    c.io.engine.close(); // simulate a network drop (not a deliberate disconnect)
    await reconnected;
    await h.settled(c);

    expect(c.id).not.toBe(oldId);
    expect(await h.socketCount(ALICE)).toBe(1);
    // Membership rooms are re-seeded server-side on every connect…
    expect(await h.roomsOf(ALICE)).toEqual([channelRoom(DM), channelRoom(GROUP_A), `user:${ALICE}`].sort());
    // …but public-channel subscriptions are per-socket: the client must re-subscribe.
    expect(await h.roomsOf(ALICE)).not.toContain(publicChannelRoom(GROUP_B));
    expect(h.presence.slice(-2)).toEqual([
      { op: 'offline', userId: ALICE },
      { op: 'online', userId: ALICE },
    ]);

    const got = waitFor<{ n: number }>(c, 'lc_drop');
    getBus().emit('lc_drop', channelRoom(GROUP_A), { n: 1 });
    expect((await got).n).toBe(1);

    c.io.opts.reconnection = false;
    await hangUp(c, ALICE);
  });

  it('5 reconnect cycles leave no duplicate handlers or stale sockets', async () => {
    const perEvent = ['disconnect', 'subscribe_public_channel', 'unsubscribe_public_channel', 'send_message', 'typing_start', 'mark_read', 'fire_action'];
    let last: ClientSocket | undefined;
    for (let i = 0; i < 5; i++) {
      last = await h.connectReady(ALICE);
      const server = h.io.of('/').sockets.get(last.id!)!;
      for (const ev of perEvent) expect(server.listenerCount(ev), `${ev} on cycle ${i}`).toBe(1);
      expect(h.io.of('/').sockets.size).toBe(1);
      if (i < 4) await hangUp(last, ALICE);
    }

    // The surviving socket receives a room broadcast exactly once.
    const seen = collect(last!, 'lc_once');
    getBus().emit('lc_once', channelRoom(GROUP_A), {});
    await delay(150);
    seen.stop();
    expect(seen.items).toHaveLength(1);

    await hangUp(last!, ALICE);
    expect(h.io.of('/').sockets.size).toBe(0);
    expect(h.io.of('/').adapter.rooms.get(channelRoom(GROUP_A))).toBeUndefined();
  });
});

// ─── Kicked user is evicted AFTER receiving the kick ─────────────────────────
describe('kicked / banned user gets the live kick before eviction', () => {
  // Minimal ctx: an authenticated operator; the only direct db read the resolver
  // does (channelOwner) gets "owned by someone else".
  const fakeDb = new Proxy({}, {
    get: (_t, prop) => (prop === 'executeTakeFirst' ? async () => ({ owner_user_id: 'lc-owner' }) : () => fakeDb),
  });
  const ctx = { auth: { userId: OPERATOR }, db: fakeDb } as never;
  const mutation = messengerResolvers.Mutation as unknown as Record<
    string,
    (root: unknown, args: unknown, ctx: unknown, info: unknown) => Promise<boolean>
  >;

  async function assertKick(resolverName: 'messengerRemoveMember' | 'messengerBanMember', expectedState?: string) {
    const carol = await h.connectReady(CAROL);
    const second = await h.connectReady(CAROL);
    await second.emitWithAck('subscribe_public_channel', { channelUrl: GROUP_A });
    const secondLeft = waitFor<{ user: string }>(second, 'user_left');
    const bob = await h.connectReady(BOB);
    await carol.emitWithAck('subscribe_public_channel', { channelUrl: GROUP_A });
    expect(await h.roomsOf(CAROL)).toEqual([channelRoom(GROUP_A), publicChannelRoom(GROUP_A), `user:${CAROL}`].sort());

    const carolLeft = waitFor<{ channelUrl: string; user: string }>(carol, 'user_left');
    const carolChanged = waitFor<{ channelUrl: string; userId: string; state?: string }>(carol, 'membership_changed');
    const bobLeft = waitFor<{ user: string }>(bob, 'user_left');

    const ok = await mutation[resolverName]!({}, { channelUrl: GROUP_A, userId: CAROL }, ctx, {});
    expect(ok).toBe(true);

    // The kicked user's own sockets received the kick…
    expect(await carolLeft).toEqual({ channelUrl: GROUP_A, user: CAROL });
    expect(await carolChanged).toMatchObject({ channelUrl: GROUP_A, userId: CAROL, ...(expectedState ? { state: expectedState } : {}) });
    expect((await bobLeft).user).toBe(CAROL);
    expect((await secondLeft).user).toBe(CAROL);
    expect([...h.io.of('/').sockets.get(second.id!)!.rooms].sort()).toEqual([second.id, `user:${CAROL}`].sort());
    await hangUp(second, CAROL);

    // …and were then evicted from both the channel room and its public room.
    expect(await h.roomsOf(CAROL)).toEqual([`user:${CAROL}`]);
    const carolAfter = probe(carol, 'lc_after_kick');
    const carolAfterPublic = probe(carol, 'lc_after_kick_public');
    const bobAfter = waitFor<{ n: number }>(bob, 'lc_after_kick');
    getBus().emit('lc_after_kick', channelRoom(GROUP_A), { n: 1 });
    getBus().emit('lc_after_kick_public', publicChannelRoom(GROUP_A), { n: 1 });
    expect((await bobAfter).n).toBe(1);
    expect(await carolAfter).toBe('timeout');
    expect(await carolAfterPublic).toBe('timeout');

    await hangUp(carol, CAROL);
    await hangUp(bob, BOB);
  }

  it('messengerRemoveMember (operator kick, real resolver)', async () => {
    store.calls.length = 0;
    await assertKick('messengerRemoveMember');
    expect(store.calls).toEqual([`remove:${GROUP_A}:${CAROL}`]);
  });

  it('messengerBanMember (real resolver)', async () => {
    store.calls.length = 0;
    await assertKick('messengerBanMember', 'banned');
    expect(store.calls).toEqual([`ban:${GROUP_A}:${CAROL}`]);
  });

  it('control: evicting BEFORE emitting would lose the kick (proves the order matters)', async () => {
    const carol = await h.connectReady(CAROL);
    getBus().leaveRoom(CAROL, GROUP_A);
    const missed = probe(carol, 'user_left');
    getBus().emit('user_left', channelRoom(GROUP_A), { channelUrl: GROUP_A, user: CAROL });
    expect(await missed).toBe('timeout');
    await hangUp(carol, CAROL);
  });
});

it.each(['online', 'offline'])('discards a stale %s room lookup after a full reconnect', async phase => {
  const deferred = Promise.withResolvers<string[]>();
  let reads = 0;
  const server = await startRealtime({
    users: h.users,
    overrides: {
      getUserChannelUrls: async userId => {
        if (userId === BOB) return [GROUP_A, GROUP_B];
        reads++;
        if (reads === (phase === 'online' ? 2 : 3)) return deferred.promise;
        return reads <= 3 ? [GROUP_A] : [GROUP_B];
      },
    },
  });
  try {
    const observer = await server.connectReady(BOB);
    const first = await server.connectReady(ALICE);
    server.io.of('/').sockets.get(first.id!)!.disconnect(true);
    await vi.waitFor(() => expect(reads).toBe(3));
    const events = collect<{ channelUrl: string; isOnline: boolean }>(observer, 'user_presence');
    const second = await server.connectReady(ALICE);
    if (phase === 'offline') server.io.of('/').sockets.get(second.id!)!.disconnect(true);
    const online = phase === 'online';
    await vi.waitFor(() => expect(events.items.at(-1)).toMatchObject({ channelUrl: GROUP_B, isOnline: online }));
    deferred.resolve([GROUP_A]);
    await new Promise(resolve => setImmediate(resolve));
    const drained = waitFor(observer, 'presence_drained');
    getBus().emit('presence_drained', channelRoom(GROUP_B), {});
    await drained;
    expect(events.items.filter(event => event.isOnline === online).map(event => event.channelUrl)).toEqual([GROUP_B]);
  } finally {
    deferred.resolve([]);
    await server.close();
  }
});

it('delivers the first online transition if the opening tab closes during the room refresh', async () => {
  const refresh = Promise.withResolvers<string[]>();
  let reads = 0;
  const server = await startRealtime({
    users: h.users,
    overrides: {
      getUserChannelUrls: async userId => userId === ALICE && ++reads === 2 ? refresh.promise : [GROUP_A],
    },
  });
  try {
    const bob = await server.connectReady(BOB);
    const first = await server.connectReady(ALICE);
    await server.connectReady(ALICE);
    const online = waitFor(bob, 'user_presence');
    server.io.of('/').sockets.get(first.id!)!.disconnect(true);
    refresh.resolve([GROUP_A]);
    expect(await online).toMatchObject({ userId: ALICE, isOnline: true });
  } finally {
    refresh.resolve([]);
    await server.close();
  }
});

it('skips opening when a socket disconnects during room loading', async () => {
  const pending = Promise.withResolvers<string[]>();
  const getUserChannelUrls = vi.fn(() => pending.promise);
  const server = await startRealtime({ users: h.users, overrides: { getUserChannelUrls } });
  try {
    const client = server.connect(ALICE);
    await waitFor(client, 'connect');
    expect(getUserChannelUrls).toHaveBeenCalledWith(ALICE);
    server.io.of('/').sockets.get(client.id!)!.disconnect(true);
    pending.resolve([GROUP_A]);
    await waitFor(client, 'disconnect');
    expect(server.presence).toEqual([]);
  } finally {
    pending.resolve([]);
    await server.close();
  }
});

it('closes a late open once after disconnect during setup', async () => {
  const pending = Promise.withResolvers<boolean>();
  const openConnection = vi.fn(() => pending.promise);
  const closeConnection = vi.fn(async () => true);
  const server = await startRealtime({ users: h.users, overrides: { openConnection, closeConnection } });
  try {
    const client = await server.connectReady(ALICE);
    const id = client.id!;
    expect(openConnection).toHaveBeenCalledWith(ALICE, id);
    server.io.of('/').sockets.get(id)!.disconnect(true);
    pending.resolve(true);
    await vi.waitFor(() => expect(closeConnection).toHaveBeenCalledWith(ALICE, id));
    expect(closeConnection).toHaveBeenCalledTimes(1);
  } finally {
    pending.resolve(true);
    await server.close();
  }
});

it('renews every 30 seconds and stops immediately on logout', async () => {
  const renewConnection = vi.fn(async () => {});
  const server = await startRealtime({ users: h.users, overrides: { renewConnection } });
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    const client = await server.connectReady(ALICE);
    vi.advanceTimersByTime(29_999);
    expect(renewConnection).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_001);
    expect(renewConnection).toHaveBeenCalledTimes(3);
    expect(renewConnection).toHaveBeenCalledWith(ALICE, client.id);
    server.io.of('/').sockets.get(client.id!)!.disconnect(true);
    vi.advanceTimersByTime(30_000);
    expect(renewConnection).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
    await server.close();
  }
});
