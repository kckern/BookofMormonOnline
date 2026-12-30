import { expect, it, vi } from 'vitest';
import { collect, startRealtime, waitFor } from '../helpers/realtimeServer.js';
import { getBus } from '../../src/realtime/RealtimeBus.js';
import { emitPublicChannelEvent } from '../../src/messaging/policy.js';

const users = {
  reader: { token: 'one', channels: ['private'] },
  other: { token: 'two', channels: ['user:reader', 'public:private'] },
};

it('keeps caller-chosen URLs separate from personal and secondary rooms', async () => {
  const h = await startRealtime({ users, readable: () => true });
  try {
    const reader = await h.connectReady('reader');
    const other = await h.connectReady('other');
    const seen = collect<string>(other, 'probe');
    const own = collect<string>(reader, 'probe');
    const bus = getBus();
    bus.emit('probe', 'user:reader', 'personal');
    bus.joinRoom('reader', 'another');
    emitPublicChannelEvent('probe', 'private', 'private content');
    emitPublicChannelEvent('probe', 'another', 'later join');
    emitPublicChannelEvent('probe', 'user:reader', 'ordinary');
    emitPublicChannelEvent('probe', 'public:private', 'second');
    const drained = [waitFor(reader, 'end'), waitFor(other, 'end')];
    h.io.emit('end');
    await Promise.all(drained);
    expect.soft(seen.items).toEqual(['ordinary', 'second']);
    expect(own.items).toEqual(['personal', 'private content', 'later join']);
  } finally {
    await h.close();
  }
});

it('retries a failed room sync without declaring premature readiness', async () => {
  const lookup = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(['private']);
  const h = await startRealtime({ users, overrides: { getUserChannelUrls: lookup } });
  try {
    const client = h.connect('reader');
    expect(await waitFor(client, 'rooms_ready', 3000)).toEqual({});
    expect(lookup.mock.calls.length).toBeGreaterThanOrEqual(2);
    const event = waitFor(client, 'message_received');
    emitPublicChannelEvent('message_received', 'private', { id: 'delivered' });
    expect(await event).toEqual({ id: 'delivered' });
  } finally {
    await h.close();
  }
});

it('cancels an outstanding subscription when the reader switches away', async () => {
  const access = Promise.withResolvers<{ canRead: boolean }>();
  const lookup = vi.fn(() => access.promise);
  const h = await startRealtime({ users, overrides: { getChannelAccess: lookup } });
  try {
    const client = await h.connectReady('reader');
    const payload = { channelUrl: 'beta' };
    const sub = client.timeout(2000).emitWithAck('subscribe_public_channel', payload);
    await vi.waitFor(() => expect(lookup).toHaveBeenCalled());
    await client.timeout(2000).emitWithAck('unsubscribe_public_channel', payload);
    access.resolve({ canRead: true });
    expect(await sub).toMatchObject({ success: false });
    expect(await h.roomsOf('reader')).not.toContain('public:beta');
  } finally {
    await h.close();
  }
});

it('revocation invalidates a pending subscription, even when lookup returns readable', async () => {
  const access = Promise.withResolvers<{ canRead: boolean }>();
  const lookup = vi.fn(() => access.promise);
  const h = await startRealtime({ users, overrides: { getChannelAccess: lookup } });
  try {
    const client = await h.connectReady('reader');
    const sub = client.timeout(2000).emitWithAck('subscribe_public_channel', { channelUrl: 'private' });
    await vi.waitFor(() => expect(lookup).toHaveBeenCalled());
    getBus().leaveRoom('reader', 'private');
    access.resolve({ canRead: true });
    expect.soft(await sub).toMatchObject({ success: false });
    expect(await h.roomsOf('reader')).toEqual(['user:reader']);
  } finally {
    await h.close();
  }
});

it('evicts both subscription types on every socket without disturbing another channel', async () => {
  const h = await startRealtime({ users, readable: () => true });
  try {
    for (let i = 0; i < 2; i++) {
      const c = await h.connectReady('reader');
      for (const channelUrl of ['private', 'beta']) {
        expect(await c.timeout(2000).emitWithAck('subscribe_public_channel', { channelUrl })).toEqual({ success: true });
      }
    }
    getBus().leaveRoom('reader', 'private');
    expect(await h.roomsOf('reader')).toEqual(['public:beta', 'user:reader']);
  } finally {
    await h.close();
  }
});

it('signals readiness only after resolving a stale initial lookup and excluding revoked rooms', async () => {
  const pending = Promise.withResolvers<string[]>();
  const lookup = vi.fn(() => pending.promise);
  const h = await startRealtime({ users, overrides: { getUserChannelUrls: lookup } });
  try {
    const client = h.connect('reader');
    const ready = vi.fn();
    client.on('rooms_ready', ready);
    await waitFor(client, 'connect');
    await vi.waitFor(() => expect(lookup).toHaveBeenCalled());
    expect(ready).not.toHaveBeenCalled();
    getBus().leaveRoom('reader', 'private');
    pending.resolve(['private', 'survives']);
    await vi.waitFor(() => expect(h.presence).toHaveLength(1));
    const seen = collect<string>(client, 'probe');
    const drained = waitFor(client, 'end');
    emitPublicChannelEvent('probe', 'private', 'revoked');
    emitPublicChannelEvent('probe', 'survives', 'retained');
    h.io.emit('end');
    await drained;
    expect.soft(seen.items).toEqual(['retained']);
    expect(ready).toHaveBeenCalledOnce();
  } finally {
    await h.close();
  }
});
