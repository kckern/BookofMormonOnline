import type { NotificationDTO } from '../messaging/notifications.js';

// Read-time quality guardrails for the bell feed (spec §6, 2026-08-06): fold
// same-target low-value events into one item with a count, and cap each
// low-value type so one category cannot drown the feed. Pure and DB-free: the
// merge in getNotifications() hands it the final item list.

export interface TierConfig {
  /** High = always surfaces, never coalesced or capped. Low = coalesced and capped. */
  priority: 'high' | 'low';
  /** Fold events sharing (type, message_id) into one item. */
  coalesce: boolean;
  /** Newest N items of this type kept; the rest are reported as overflow. */
  cap: number;
  /** Phrase appended to the actor names of a folded item, e.g. "reacted to your message". */
  groupVerb?: string;
  /**
   * What makes two events of this type "the same target". Defaults to message_id.
   * Return null to keep an item unfolded. Study items have no target message and
   * fold per UTC day instead.
   */
  foldKey?: (n: NotificationDTO) => string | null;
}

/** UTC calendar day (YYYY-MM-DD) of an ms-epoch timestamp. */
export function utcDay(ms: number | Date): string {
  return new Date(typeof ms === 'number' ? ms : ms.getTime()).toISOString().slice(0, 10);
}

/**
 * Per-type tiers. Tunable here without touching the merge. The caps are
 * conservative defaults: the spec leaves exact numbers open (see the
 * guardrails plan).
 */
export const TIERS: Record<string, TierConfig> = {
  reply: { priority: 'high', coalesce: false, cap: Infinity },
  mention: { priority: 'high', coalesce: false, cap: Infinity },
  reaction: { priority: 'low', coalesce: true, cap: 5, groupVerb: 'reacted to your message' },
  invite: { priority: 'low', coalesce: false, cap: 5 },
  // "Ann started studying Alma 32" (docs/specs/2026-11-30-studying-notifications.md §5.3):
  // one row per actor per day, folded across actors per UTC day.
  study: {
    priority: 'low', coalesce: true, cap: 3, groupVerb: 'started studying today',
    foldKey: (n) => (Number.isFinite(n.created_at) ? utcDay(n.created_at) : null),
  },
};

/** The same tiers with the per-type cap lifted (the "show all" view). Folding still applies. */
export const UNCAPPED: Record<string, TierConfig> = Object.fromEntries(
  Object.entries(TIERS).map(([type, tier]) => [type, { ...tier, cap: Infinity }]),
);

// A type we have no tier for is a future producer's: never hide it.
const HIGH: TierConfig = { priority: 'high', coalesce: false, cap: Infinity };

export interface CoalescedNotification extends NotificationDTO {
  /** Underlying events folded into this item (1 when nothing was folded). */
  count: number;
  /** Distinct actors, newest first. */
  actors: NotificationDTO['actor'][];
  /** Public ids of every folded event, newest first. Marking this item read must cover all of them. */
  member_ids: string[];
}

export interface CoalesceResult {
  items: CoalescedNotification[];
  /** Items dropped by the per-type cap, by type. Types with nothing dropped are absent. */
  overflow: Record<string, number>;
}

const actorKey = (a: NotificationDTO['actor']): string => (a ? String((a as { user_id?: string }).user_id ?? a.nickname) : '');

function groupText(actors: NotificationDTO['actor'][], verb: string): string {
  const lead = actors[0]?.nickname ?? 'Someone';
  const others = actors.length - 1;
  if (others <= 0) return `${lead} ${verb}`;
  return `${lead} and ${others} ${others === 1 ? 'other' : 'others'} ${verb}`;
}

function fold(group: NotificationDTO[], tier: TierConfig): CoalescedNotification {
  const members = [...group].sort((a, b) => b.created_at - a.created_at);
  const newest = members[0]!; // fold() is only called with a non-empty group
  const seen = new Set<string>();
  const actors: NotificationDTO['actor'][] = [];
  for (const m of members) {
    const k = actorKey(m.actor);
    if (!seen.has(k)) { seen.add(k); actors.push(m.actor); }
  }
  return {
    ...newest,
    text: members.length > 1 && tier.groupVerb ? groupText(actors, tier.groupVerb) : newest.text,
    is_read: members.every((m) => m.is_read),
    count: members.length,
    actors,
    member_ids: members.map((m) => m.id),
  };
}

export function coalesceNotifications(
  input: NotificationDTO[],
  tiers: Record<string, TierConfig> = TIERS,
): CoalesceResult {
  const tierOf = (type: string): TierConfig => tiers[type] ?? HIGH;

  // Fold. Group key is (type, foldKey) with foldKey defaulting to message_id; an
  // event with no fold key (no target) never folds.
  const groups = new Map<string, NotificationDTO[]>();
  const order: string[] = [];
  input.forEach((item, i) => {
    const tier = tierOf(item.type);
    const fk = tier.coalesce ? (tier.foldKey ? tier.foldKey(item) : item.message_id) : null;
    const key = fk ? `${item.type}\u0000${fk}` : `solo\u0000${i}`;
    if (!groups.has(key)) { groups.set(key, []); order.push(key); }
    groups.get(key)!.push(item);
  });
  const folded = order.map((k) => {
    const g = groups.get(k)!;
    const tier = tierOf(g[0]!.type);
    return { item: fold(g, tier), tier };
  });

  // Cap each low-value type independently, newest first.
  folded.sort((a, b) => b.item.created_at - a.item.created_at);
  const kept: CoalescedNotification[] = [];
  const perType = new Map<string, number>();
  const overflow: Record<string, number> = {};
  for (const { item, tier } of folded) {
    const used = perType.get(item.type) ?? 0;
    if (tier.priority === 'low' && used >= tier.cap) {
      overflow[item.type] = (overflow[item.type] ?? 0) + 1;
      continue;
    }
    perType.set(item.type, used + 1);
    kept.push(item);
  }
  return { items: kept, overflow };
}
