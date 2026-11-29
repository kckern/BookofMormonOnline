// Live "coalesce-and-update" for the bell (notification spec §6): the first
// event on a target adds an item; later same-target low-value events update that
// item in place instead of adding another. Mirrors the server's fold in
// backend/src/notifications/coalesce.ts (only reactions fold today); the next
// fetch from the server is authoritative either way.

const FOLDS = { reaction: "reacted to your message" };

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
export function foldIncomingNotification(items, notif) {
  const verb = FOLDS[notif.type];
  const idx = verb && notif.message_id
    ? items.findIndex((n) => n.type === notif.type && n.message_id === notif.message_id)
    : -1;

  if (idx === -1) {
    return { items: [notif, ...items], merged: false, unreadDelta: notif.is_read ? 0 : 1 };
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
