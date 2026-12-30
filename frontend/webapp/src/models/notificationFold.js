// Live "coalesce-and-update" for the bell (notification spec §6): the first
// event on a target adds an item; later same-target low-value events update that
// item in place instead of adding another. Mirrors the server's fold in
// backend/src/notifications/coalesce.ts (reactions fold per message, study items
// fold per UTC day); the next fetch from the server is authoritative either way.

/** UTC calendar day (YYYY-MM-DD) of an ms-epoch timestamp, or null. */
export const utcDay = (ms) => {
  const t = Number(ms);
  return Number.isFinite(t) && t > 0 ? new Date(t).toISOString().slice(0, 10) : null;
};

const FOLDS = {
  reaction: { verb: "reacted to your message", key: (n) => n.message_id || null },
  // "Ann started studying Alma 32" (spec 2026-11-30 §5.3): one per actor per day,
  // folded across actors per UTC day. A single item keeps the server's text.
  study: { verb: "started studying today", key: (n) => utcDay(n.created_at) },
};

const actorKey = (a) => (a ? String(a.user_id ?? a.nickname ?? "") : "");

function foldText(actors, verb) {
  const lead = actors[0]?.nickname ?? "Someone";
  const others = actors.length - 1;
  if (others <= 0) return `${lead} ${verb}`;
  return `${lead} and ${others} ${others === 1 ? "other" : "others"} ${verb}`;
}

/**
 * @returns {{ items: object[], merged: boolean, unreadDelta: number }}
 *   unreadDelta is how much the bell badge moves.
 */
export function foldIncomingNotification(items, notif, expanded = false) {
  const fold = FOLDS[notif.type];
  const key = fold ? fold.key(notif) : null;
  const verb = fold?.verb;
  const idx = key
    ? items.findIndex((n) => n.type === notif.type && fold.key(n) === key)
    : -1;

  if (idx === -1) {
    const next = [notif, ...items];
    let unreadDelta = notif.is_read ? 0 : 1;
    if (key && notif.type === "study" && !expanded) {
      const days = next.filter(n => n.type === "study").sort((a, b) => b.created_at - a.created_at);
      if (days.length > 3) {
        const hidden = new Set(days.slice(3));
        for (const item of hidden) if (!item.is_read) unreadDelta--;
        return { items: next.filter(n => !hidden.has(n)), merged: false, unreadDelta, overflowDelta: hidden.size };
      }
    }
    return { items: next, merged: false, unreadDelta };
  }

  const prev = items[idx];
  const known = prev.member_ids || [prev.id];
  if (known.includes(notif.id)) return { items, merged: true, unreadDelta: 0 }; // same event twice

  const prevActors = prev.actors || (prev.actor ? [prev.actor] : []);
  const actors = [notif.actor, ...prevActors].filter(Boolean)
    .filter((a, i, all) => all.findIndex((x) => actorKey(x) === actorKey(a)) === i);
  const folded = {
    ...prev,
    id: notif.id, // the newest member's id; the server resolves the whole group from it
    actor: notif.actor ?? prev.actor,
    // Mirror the server's fold, which takes the newest member's target.
    channel_url: notif.channel_url ?? prev.channel_url,
    actors,
    member_ids: [notif.id, ...known],
    count: (prev.count || known.length) + 1,
    created_at: Math.max(prev.created_at || 0, notif.created_at || 0),
    text: foldText(actors, verb),
    is_read: false,
  };
  const rest = items.filter((_, i) => i !== idx);
  return { items: [folded, ...rest], merged: true, unreadDelta: prev.is_read ? 1 : 0 };
}
