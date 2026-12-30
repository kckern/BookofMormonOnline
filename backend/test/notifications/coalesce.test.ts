import { describe, expect, it } from 'vitest';
import type { NotificationDTO } from '../../src/messaging/notifications.js';
import { coalesceNotifications, TIERS, UNCAPPED, utcDay, type TierConfig } from '../../src/notifications/coalesce.js';

const actor = (id: string, nickname: string) => ({ user_id: id, nickname }) as NotificationDTO['actor'];

let seq = 0;
const n = (over: Partial<NotificationDTO>): NotificationDTO => ({
  id: `n${++seq}`,
  type: 'reaction',
  actor: actor('u1', 'Ann'),
  channel_url: 'ch',
  message_id: 'm1',
  text: 'Ann reacted to your message',
  created_at: 1000 + seq,
  is_read: false,
  ...over,
});

describe('coalesceNotifications', () => {
  it('folds reactions on the same message into one item with a count, newest first', () => {
    const a = n({ id: 'r1', actor: actor('u1', 'Ann'), created_at: 1000 });
    const b = n({ id: 'r2', actor: actor('u2', 'Bo'), created_at: 3000 });
    const c = n({ id: 'r3', actor: actor('u3', 'Cy'), created_at: 2000 });
    const { items } = coalesceNotifications([a, b, c]);
    expect(items).toHaveLength(1);
    const [g] = items;
    expect(g.count).toBe(3);
    expect(g.id).toBe('r2'); // newest member's public id
    expect(g.created_at).toBe(3000);
    expect(g.member_ids).toEqual(['r2', 'r3', 'r1']);
    expect(g.actors.map((x) => x?.nickname)).toEqual(['Bo', 'Cy', 'Ann']);
    expect(g.text).toBe('Bo and 2 others reacted to your message');
  });

  it('does not fold reactions on different messages', () => {
    const { items } = coalesceNotifications([n({ message_id: 'm1' }), n({ message_id: 'm2' })]);
    expect(items).toHaveLength(2);
    expect(items.every((i) => i.count === 1)).toBe(true);
  });

  it('counts one actor reacting twice as one actor but two events', () => {
    const a = n({ id: 'x1', actor: actor('u1', 'Ann'), created_at: 1 });
    const b = n({ id: 'x2', actor: actor('u1', 'Ann'), created_at: 2 });
    const [g] = coalesceNotifications([a, b]).items;
    expect(g.count).toBe(2);
    expect(g.actors).toHaveLength(1);
    expect(g.text).toBe('Ann reacted to your message');
  });

  it('is read only when every member is read', () => {
    const a = n({ is_read: true, created_at: 1 });
    const b = n({ is_read: false, created_at: 2 });
    expect(coalesceNotifications([a, b]).items[0].is_read).toBe(false);
    expect(coalesceNotifications([a, { ...b, is_read: true }]).items[0].is_read).toBe(true);
  });

  it('never coalesces or caps high-tier types', () => {
    const replies = Array.from({ length: 12 }, (_, i) => n({ type: 'reply', message_id: 'same', created_at: i }));
    const { items, overflow } = coalesceNotifications(replies);
    expect(items).toHaveLength(12);
    expect(items.every((i) => i.count === 1)).toBe(true);
    expect(overflow).toEqual({});
  });

  it('caps a low-tier type to its newest N groups and reports the overflow', () => {
    const many = Array.from({ length: TIERS.reaction.cap + 3 }, (_, i) => n({ message_id: `m${i}`, created_at: i }));
    const { items, overflow } = coalesceNotifications(many);
    expect(items).toHaveLength(TIERS.reaction.cap);
    expect(Math.min(...items.map((i) => i.created_at))).toBe(3); // the 3 oldest dropped
    expect(overflow).toEqual({ reaction: 3 });
  });

  it('keeps the cap per type, so one category cannot hide another', () => {
    const reactions = Array.from({ length: TIERS.reaction.cap + 2 }, (_, i) => n({ message_id: `m${i}`, created_at: i }));
    const reply = n({ type: 'reply', message_id: 'r', created_at: -5 }); // oldest of all
    const { items } = coalesceNotifications([...reactions, reply]);
    expect(items.some((i) => i.type === 'reply')).toBe(true);
  });

  it('treats an unknown (future) type as high tier so it is never hidden', () => {
    const items = Array.from({ length: 9 }, (_, i) => n({ type: 'future_thing', created_at: i }));
    const out = coalesceNotifications(items);
    expect(out.items).toHaveLength(9);
    expect(out.overflow).toEqual({});
  });

  it('honours an injected tier config (tunable without code changes)', () => {
    const tiers: Record<string, TierConfig> = { reaction: { priority: 'low', coalesce: false, cap: 1 } };
    const { items, overflow } = coalesceNotifications([n({ created_at: 1 }), n({ created_at: 2 })], tiers);
    expect(items).toHaveLength(1);
    expect(overflow).toEqual({ reaction: 1 });
  });

  it('returns items newest first and never mutates its input', () => {
    const input = [n({ type: 'reply', created_at: 1 }), n({ type: 'reply', created_at: 9 }), n({ created_at: 5, message_id: 'z' })];
    const copy = JSON.parse(JSON.stringify(input));
    const { items } = coalesceNotifications(input);
    expect(items.map((i) => i.created_at)).toEqual([9, 5, 1]);
    expect(input).toEqual(copy);
  });

  it('handles an empty feed', () => {
    expect(coalesceNotifications([])).toEqual({ items: [], overflow: {} });
  });
});

describe('study tier (docs/specs/2026-11-30-studying-notifications.md §5.3)', () => {
  const DAY = Date.UTC(2026, 10, 30, 12); // 2026-11-30 12:00 UTC
  const HOUR = 3_600_000;
  const study = (id: string, who: string, at: number): NotificationDTO => n({
    id, type: 'study', actor: actor(who, who), channel_url: 'p1', message_id: null,
    text: `${who} started studying Alma 32`, created_at: at,
  });

  it('is registered as low priority, coalesced, cap 3', () => {
    expect(TIERS.study).toMatchObject({ priority: 'low', coalesce: true, cap: 3, groupVerb: 'started studying today' });
    expect(utcDay(DAY)).toBe('2026-11-30');
  });

  it('a single study item keeps its server text', () => {
    const [g] = coalesceNotifications([study('s1', 'Ann', DAY)]).items;
    expect(g.text).toBe('Ann started studying Alma 32');
    expect(g.count).toBe(1);
  });

  it('folds study items from the same UTC day across actors', () => {
    const { items } = coalesceNotifications([
      study('s1', 'Ann', DAY - 2 * HOUR), study('s2', 'Bo', DAY), study('s3', 'Cy', DAY - HOUR),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].text).toBe('Bo and 2 others started studying today');
    expect(items[0].member_ids).toEqual(['s2', 's3', 's1']);
    expect(items[0].id).toBe('s2');
  });

  it('does not fold across UTC days (even an hour apart over midnight)', () => {
    const midnight = Date.UTC(2026, 11, 1);
    const { items } = coalesceNotifications([study('a', 'Ann', midnight - HOUR / 2), study('b', 'Bo', midnight + HOUR / 2)]);
    expect(items).toHaveLength(2);
  });

  it('caps study at 3 folded items; the rest is overflow, and UNCAPPED shows them all', () => {
    const days = Array.from({ length: 5 }, (_, i) => study(`d${i}`, 'Ann', DAY - i * 24 * HOUR));
    const capped = coalesceNotifications(days);
    expect(capped.items).toHaveLength(3);
    expect(capped.items.map((i) => i.id)).toEqual(['d0', 'd1', 'd2']);
    expect(capped.overflow).toEqual({ study: 2 });
    expect(coalesceNotifications(days, UNCAPPED).items).toHaveLength(5);
  });

  it('leaves reaction folding unchanged (still keyed on message_id, not day)', () => {
    const r1 = n({ id: 'r1', message_id: 'm1', created_at: DAY });
    const r2 = n({ id: 'r2', message_id: 'm1', created_at: DAY - 5 * 24 * HOUR, actor: actor('u2', 'Bo') });
    const r3 = n({ id: 'r3', message_id: 'm2', created_at: DAY });
    const { items } = coalesceNotifications([r1, r2, r3]);
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.message_id === 'm1')!.count).toBe(2);
  });

  it('study and reaction items on the same day never fold together', () => {
    const { items } = coalesceNotifications([study('s1', 'Ann', DAY), n({ id: 'r1', created_at: DAY })]);
    expect(items).toHaveLength(2);
  });
});
