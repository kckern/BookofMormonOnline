import { randomUUID } from 'node:crypto';
import { clientReporter, flushStudyChat } from '../../src/realtime/studyChatStats.js';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { startRealtime, type RealtimeHarness } from '../helpers/realtimeServer.js';

const hooks = vi.hoisted(() => ({
  send: vi.fn(), reply: vi.fn(), notify: vi.fn(), bot: vi.fn(),
  rate: vi.fn(async () => true), muted: vi.fn(async () => false),
  locked: vi.fn(async () => false),
  access: vi.fn(async () => ({ joined: true, canReply: true, canPostRoot: true, explicit: false })),
  parent: vi.fn(async () => ({ parent_message_id: null }) as object | null),
}));

vi.mock('../../src/data/db.js', () => ({
  getDb: () => ({
    selectFrom() { return this; },
    select() { return this; },
    where() { return this; },
    executeTakeFirst: async () => ({ custom_type: 'private' }),
  }),
}));
vi.mock('../../src/messaging/sendOnce.js', () => ({ postMessageOnce: hooks.send }));
vi.mock('../../src/messaging/messages.js', () => ({ getMessage: hooks.parent }));
vi.mock('../../src/messaging/members.js', () => ({
  getMembership: async () => ({ state: 'joined' }), isMemberMuted: hooks.muted,
}));
vi.mock('../../src/messaging/policy.js', async orig => ({
  ...await orig<object>(),
  getChannelAccess: hooks.access,
  isThreadLocked: hooks.locked,
}));
vi.mock('../../src/realtime/rateLimit.js', () => ({ consumeRealtimeRateLimit: hooks.rate }));
vi.mock('../../src/realtime/botResponder.js', () => ({ maybeBotReply: hooks.bot }));
vi.mock('../../src/messaging/notifications.js', () => ({
  pushNotificationForEvent: hooks.reply, pushNotificationToUser: hooks.notify,
}));

let server: RealtimeHarness;
let socket: Awaited<ReturnType<RealtimeHarness['connectReady']>>;
const payload = {
  channelUrl: 'study', message: 'Reply', parentMessageId: '12', clientMessageId: randomUUID(),
  data: JSON.stringify({ mentionedUserIds: ['one', 'two', 'one'] }),
};
const message = { message_id: '34', message: 'Reply' };
const send = (clientMessageId: unknown = payload.clientMessageId) =>
  socket.timeout(2000).emitWithAck('send_message', { ...payload, clientMessageId });

beforeAll(async () => {
  vi.stubEnv('BOT_REALTIME_RESPONDER_ENABLED', 'true');
  server = await startRealtime({ users: { sender: { token: 'local', channels: ['study'] } } });
  socket = await server.connectReady('sender');
  hooks.send.mockResolvedValue({ inserted: false, message });
});

beforeEach(() => {
  flushStudyChat();
  vi.clearAllMocks();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await server?.close();
});

it('caps browser reports per socket, flushes once a minute and stays silent when idle', () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    const report = clientReporter();
    for (let i = 0; i < 1000; i++) report('feed_error');
    report('send_error');
    clientReporter()('ack_ok');
    vi.advanceTimersByTime(60_000);
    expect(JSON.parse(log.mock.calls[0]![0])).toEqual({ component: 'study_chat', feed_error: 30, ack_ok: 1 });
    vi.advanceTimersByTime(60_000);
    expect(log).toHaveBeenCalledTimes(1);
    report('ack_ok');
    vi.advanceTimersByTime(60_000);
    expect(JSON.parse(log.mock.calls[1]![0])).toEqual({ component: 'study_chat', ack_ok: 1 });
  } finally {
    vi.useRealTimers();
    log.mockRestore();
  }
});

it('separates durable replies, retries, denials and errors without logging identities or content', async () => {
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    socket.emit('study_signal', { message: 'secret text' });
    socket.emit('study_signal', 'stored_reply');
    socket.emit('study_signal', 'ack_missing');
    hooks.send.mockResolvedValueOnce({ inserted: true, message });
    await send();
    await send();
    hooks.muted.mockResolvedValueOnce(true);
    await send();
    hooks.send.mockRejectedValueOnce(new Error('secret text'));
    expect(await send()).toMatchObject({ success: false });
    expect(log).not.toHaveBeenCalled();
    flushStudyChat();
    flushStudyChat();
    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0]![0];
    expect(JSON.parse(line)).toMatchObject({
      component: 'study_chat', attempts: 4, stored_reply: 1, replay: 1, broadcast: 1,
      denied: 1, send_error: 1, ack_missing: 1,
    });
    expect(line).not.toMatch(/secret text|sender|Reply|mentionedUserIds/);
    expect(line).not.toContain(payload.clientMessageId);
  } finally { log.mockRestore(); }
});

it('acknowledges twice but delivers each reply effect once', async () => {
  hooks.send.mockResolvedValueOnce({ inserted: true, message });
  const received = vi.fn();
  const unread = vi.fn();
  socket.on('message_received', received);
  socket.on('unread_count_changed', unread);
  expect(await send()).toEqual({ success: true, message });
  expect(await send()).toEqual({ success: true, message });
  expect(hooks.send).toHaveBeenCalledTimes(2);
  expect(hooks.send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    userId: 'sender', channelUrl: 'study', parentMessageId: '12', data: payload.data,
  }), payload.clientMessageId, expect.any(Function));
  expect(received.mock.calls).toEqual([[message]]);
  expect(unread.mock.calls).toEqual([[{ channelUrl: 'study' }]]);
  expect(hooks.bot.mock.calls).toEqual([[expect.anything(), 'study', message]]);
  expect(hooks.reply.mock.calls).toEqual([[expect.anything(), {
    type: 'reply', targetMessageId: '12', actorId: 'sender', sourceMessageId: '34',
  }]]);
  expect(hooks.notify.mock.calls.map(([, event]) => [event.type, event.userId, event.messageId]))
    .toEqual([['mention', 'one', '34'], ['mention', 'two', '34']]);
});

it('checks rate, parent, lock and mute again before replay', async () => {
  expect(await send()).toEqual({ success: true, message });
  hooks.rate.mockResolvedValueOnce(false);
  expect(await send()).toMatchObject({ success: false, error: 'rate limit exceeded' });
  hooks.parent.mockResolvedValueOnce(null);
  expect(await send()).toMatchObject({ success: false, error: expect.stringMatching(/parent/) });
  hooks.locked.mockResolvedValueOnce(true);
  expect(await send()).toMatchObject({ success: false, error: expect.stringMatching(/replies/) });
  hooks.muted.mockResolvedValueOnce(true);
  expect(await send()).toMatchObject({ success: false, error: expect.stringMatching(/muted/) });
  expect(hooks.send).toHaveBeenCalledTimes(1);
});

it.each(['muted', 'locked'] as const)('rejects a reply when %s while waiting for the lock', async guard => {
  hooks[guard].mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  hooks.send.mockImplementationOnce(async (db, _params, _key, authorize) => {
    await authorize(db);
    return { inserted: false, message };
  });
  expect(await send()).toEqual({
    success: false, error: guard === 'muted' ? 'You are muted in this channel' : 'replies are not allowed',
  });
});

it('refreshes audience attribution and bot eligibility after waiting for the lock', async () => {
  hooks.access.mockResolvedValueOnce({ joined: true, canReply: true, canPostRoot: true, explicit: false })
    .mockResolvedValueOnce({ joined: false, canReply: true, canPostRoot: false, explicit: true });
  hooks.send.mockImplementationOnce(async (db, _params, _key, authorize) => {
    const metadata = await authorize(db);
    return { inserted: true, message: { ...message, metadata } };
  });
  expect(await send()).toEqual({
    success: true, message: { ...message, metadata: { participantRole: 'audience' } },
  });
  expect(hooks.bot).not.toHaveBeenCalled();
});

it('rejects malformed keys without writing', async () => {
  for (const key of ['', 'bad', 123, null, [randomUUID()]]) {
    expect(await send(key)).toEqual({ success: false, error: expect.stringMatching(/UUID/) });
  }
  expect(hooks.send).not.toHaveBeenCalled();
});
