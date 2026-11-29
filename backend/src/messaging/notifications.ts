/**
 * notifications.ts — derives a per-user notification feed from existing messenger
 * data. There is no dedicated notifications table; the events that matter to a
 * user are reconstructed in bulk from three existing sources:
 *
 *   1. REPLY    — someone posted a reply (parent_message_id set) to a top-level
 *                 message the user authored.
 *   2. REACTION — someone reacted (messenger_reactions) to a message the user
 *                 authored.
 *   3. INVITE   — the user has a membership row in state='invited' (group invite).
 *
 * Read state has no per-row column either, so it is stored in the user's
 * messenger_users.metadata JSON:
 *   - notificationsReadAt: ms-epoch watermark. Everything older is read.
 *     "mark all read" advances this to NOW().
 *   - notificationsRead: string[] of notification ids explicitly marked read
 *     via single mark-read (appended on write). "mark all read" clears this
 *     array as it advances the watermark, so it can't grow unbounded across
 *     mark-all cycles.
 *
 * A notification id is deterministic from its source so the same event always
 * produces the same id (idempotent mark-read across refetches):
 *   reply:<replyMessageId>  reaction:<messageId>:<actorId>:<key>  invite:<channelUrl>
 *
 * Assembly follows the codebase bulk pattern: a constant number of queries
 * regardless of how many notifications are produced (one query per source +
 * one getUsers() for every actor).
 */

import type { Kysely } from 'kysely';
import type { DB } from '../../codegen/db.js';
import type { UserDTO } from './dto.js';
import { getUser, getUsers } from './users.js';
import { getUserMetadata, updateUserMetadata } from './users.js';
import { notify } from '../notifications/notify.js';
import { rowToDTO } from '../notifications/store.js';
import { coalesceNotifications, UNCAPPED, type CoalescedNotification } from '../notifications/coalesce.js';

// The derived feed emits the first three. The bom_notification table can also
// hold richer, non-derived types (see the taxonomy in
// docs/specs/2026-08-06-notifications-architecture.md). The (string & {}) member
// keeps literal autocomplete for known types while accepting forward-compatible
// values written by future producers — so rowToDTO needs no unchecked cast.
export type NotificationType =
  | 'reply'
  | 'reaction'
  | 'invite'
  | 'mention'
  | 'group_activity'
  | 'group_admin'
  | 'plan_reminder'
  | 'plan_progress'
  | 'announcement'
  | (string & {});

export interface NotificationDTO {
  id: string;
  type: NotificationType;
  actor: UserDTO | null;
  /** Channel the event happened in (for navigation). */
  channel_url: string | null;
  /** The message the event targets (reply parent / reacted message). */
  message_id: string | null;
  /** Short human-readable summary line. */
  text: string;
  /** ms-epoch of the event. */
  created_at: number;
  is_read: boolean;
}

// How far back to look — events older than this are never surfaced (keeps the
// derivation bounded; an unread notification feed isn't an archive).
const LOOKBACK_DAYS = 30;
// Hard cap on returned notifications.
const MAX_NOTIFICATIONS = 50;

// Types whose existence is authoritatively reconstructed by the derived feed.
// A stored-only row of one of these means its source event is gone (deleted
// reply / removed reaction / declined invite) — suppress it (no ghosts).
// Future table-only types (announcement, group_activity, …) are NOT in this set
// and DO surface from the table.
const DERIVED_BACKED_TYPES = new Set(['reply', 'reaction', 'invite']);

interface ReadState {
  watermark: number; // ms-epoch
  readIds: Set<string>;
}

function lookbackDate(): Date {
  return new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
}

function toMs(d: Date | string | null): number {
  if (!d) return 0;
  return new Date(d).getTime();
}

async function getReadState(db: Kysely<DB>, userId: string): Promise<ReadState> {
  const meta = (await getUserMetadata(db, userId)) ?? {};
  const watermark = typeof meta['notificationsReadAt'] === 'number'
    ? (meta['notificationsReadAt'] as number)
    : 0;
  const readIds = Array.isArray(meta['notificationsRead'])
    ? new Set((meta['notificationsRead'] as unknown[]).filter((x): x is string => typeof x === 'string'))
    : new Set<string>();
  return { watermark, readIds };
}

// ─── getNotifications ───────────────────────────────────────────────────────────

/**
 * Build the user's notification feed (newest first). Read state is applied from
 * the user's metadata. Bulk-assembled: one query per source, one getUsers().
 */
export async function getNotifications(
  db: Kysely<DB>,
  userId: string,
  opts: { all?: boolean } = {},
): Promise<CoalescedNotification[]> {
  const merged = await getUnfoldedNotifications(db, userId);
  // Quality guardrails (spec §6): fold same-target reactions, cap low-value
  // types (`all` lifts the cap: the bell's "+X more"). Runs on the full merged
  // list, then the hard cap, so a folded item's count is not truncated.
  return coalesceNotifications(merged, opts.all ? UNCAPPED : undefined).items.slice(0, MAX_NOTIFICATIONS);
}

/** How many items the per-type caps are hiding right now (the bell's "+X more"). */
export async function getNotificationOverflow(db: Kysely<DB>, userId: string): Promise<number> {
  const { overflow } = coalesceNotifications(await getUnfoldedNotifications(db, userId));
  return Object.values(overflow).reduce((a, b) => a + b, 0);
}

/**
 * The merged feed (derived arm + durable rows) with NO folding or caps: one item
 * per event. Anything that persists or counts events (the backfill) must use this,
 * not getNotifications(), which hands back folded, capped bell items.
 */
export async function getUnfoldedNotifications(db: Kysely<DB>, userId: string): Promise<NotificationDTO[]> {
  const since = lookbackDate();

  // 1) Top-level message ids the user authored (within lookback) — the targets
  //    that replies/reactions can point at. One query.
  const authored = await db
    .selectFrom('messenger_messages')
    .select(['message_id', 'channel_url'])
    .where('user_id', '=', userId)
    .where('parent_message_id', 'is', null)
    .where((eb) => eb.or([eb('is_deleted', 'is', null), eb('is_deleted', '=', 0)]))
    .where('created_at', '>', since)
    .execute();

  const authoredIds = authored.map((r) => r.message_id);
  const channelByMessage = new Map(authored.map((r) => [r.message_id, r.channel_url] as const));

  // Fetch replies, reactions, and invites in parallel (3 queries).
  const [replyRows, reactionRows, inviteRows] = await Promise.all([
    authoredIds.length
      ? db
          .selectFrom('messenger_messages')
          .select(['message_id', 'channel_url', 'user_id', 'parent_message_id', 'created_at'])
          .where('parent_message_id', 'in', authoredIds)
          .where('user_id', '!=', userId) // not my own replies
          .where((eb) => eb.or([eb('is_deleted', 'is', null), eb('is_deleted', '=', 0)]))
          .where('created_at', '>', since)
          .orderBy('created_at', 'desc')
          .execute()
      : Promise.resolve([]),
    authoredIds.length
      ? db
          .selectFrom('messenger_reactions')
          .select(['message_id', 'user_id', 'reaction_key', 'created_at'])
          .where('message_id', 'in', authoredIds)
          .where('user_id', '!=', userId) // not my own reactions
          .where('created_at', '>', since)
          .orderBy('created_at', 'desc')
          .execute()
      : Promise.resolve([]),
    db
      .selectFrom('messenger_members')
      .innerJoin('messenger_channels', 'messenger_channels.channel_url', 'messenger_members.channel_url')
      .select([
        'messenger_members.channel_url as channel_url',
        'messenger_members.created_at as created_at',
        'messenger_channels.name as channel_name',
      ])
      .where('messenger_members.user_id', '=', userId)
      .where('messenger_members.state', '=', 'invited')
      .orderBy('messenger_members.created_at', 'desc')
      .execute(),
  ]);

  // Collect actor ids for one bulk getUsers().
  const actorIds = new Set<string>();
  for (const r of replyRows) actorIds.add(r.user_id);
  for (const r of reactionRows) actorIds.add(r.user_id);
  const users = await getUsers(db, [...actorIds]);
  const userMap = new Map(users.map((u) => [u.user_id, u]));

  const { watermark, readIds } = await getReadState(db, userId);

  const items: NotificationDTO[] = [];

  for (const r of replyRows) {
    const actor = userMap.get(r.user_id) ?? null;
    const createdMs = toMs(r.created_at);
    const id = `reply:${r.message_id}`;
    items.push({
      id,
      type: 'reply',
      actor,
      channel_url: r.channel_url,
      message_id: r.parent_message_id,
      text: `${actor?.nickname ?? 'Someone'} replied to your comment`,
      created_at: createdMs,
      is_read: createdMs <= watermark || readIds.has(id),
    });
  }

  for (const r of reactionRows) {
    const actor = userMap.get(r.user_id) ?? null;
    const createdMs = toMs(r.created_at);
    const id = `reaction:${r.message_id}:${r.user_id}:${r.reaction_key}`;
    items.push({
      id,
      type: 'reaction',
      actor,
      channel_url: channelByMessage.get(r.message_id) ?? null,
      message_id: r.message_id,
      text: `${actor?.nickname ?? 'Someone'} reacted to your message`,
      created_at: createdMs,
      is_read: createdMs <= watermark || readIds.has(id),
    });
  }

  for (const r of inviteRows) {
    const createdMs = toMs(r.created_at);
    const id = `invite:${r.channel_url}`;
    items.push({
      id,
      type: 'invite',
      actor: null,
      channel_url: r.channel_url,
      message_id: null,
      text: `You were invited to ${r.channel_name ?? 'a group'}`,
      created_at: createdMs,
      is_read: createdMs <= watermark || readIds.has(id),
    });
  }

  items.sort((a, b) => b.created_at - a.created_at);

  // Dual-read: merge durable rows with the derived feed, dedup by public id.
  const rows = await db
    .selectFrom('bom_notification')
    .select(['type', 'dedupe_key', 'payload', 'created_at', 'read_at'])
    .where('user_id', '=', userId)
    .where('created_at', '>', since)
    .where('dismissed_at', 'is', null)
    .orderBy('created_at', 'desc')
    .limit(MAX_NOTIFICATIONS)
    .execute();

  const byId = new Map<string, NotificationDTO>();
  for (const n of items) byId.set(n.id, n); // derived arm (authoritative content + existence)
  for (const row of rows) {
    const n = rowToDTO(row);
    const prev = byId.get(n.id);
    if (prev) {
      // Twin: keep the fresh derived content, OR-in the durable read state.
      byId.set(n.id, { ...prev, is_read: prev.is_read || n.is_read });
    } else if (!DERIVED_BACKED_TYPES.has(n.type)) {
      // Legitimately table-only type (no derived equivalent): surface it.
      const isRead = n.is_read || n.created_at <= watermark || readIds.has(n.id);
      byId.set(n.id, { ...n, is_read: isRead });
    }
    // else: stored-only row of a derived-backed type → source gone → suppress.
  }
  return [...byId.values()].sort((a, b) => b.created_at - a.created_at);
}

/** Count unread notifications (drives the bell badge). */
export async function getUnreadNotificationCount(
  db: Kysely<DB>,
  userId: string,
): Promise<number> {
  const items = await getNotifications(db, userId);
  return items.filter((n) => !n.is_read).length;
}

// ─── mark read ──────────────────────────────────────────────────────────────────

/**
 * Mark a notification read by adding its id to the metadata readIds set. When the
 * id belongs to a folded bell item, every event folded into it is marked.
 * Prunes ids older than the watermark on write so the array stays bounded.
 */
export async function markNotificationRead(
  db: Kysely<DB>,
  userId: string,
  notificationId: string,
): Promise<boolean> {
  if (!notificationId) return false;
  // A folded bell item stands for several events; reading it reads them all.
  // Resolve the group server-side (never trust a client-supplied id list).
  const feed = await getNotifications(db, userId);
  const group = feed.find((n) => n.id === notificationId || n.member_ids.includes(notificationId));
  const ids = group ? group.member_ids : [notificationId];
  // Stamp the durable rows first (before the fast-path check so it runs even
  // when metadata already has the ids but the rows were never stamped).
  await db
    .updateTable('bom_notification')
    .set({ read_at: new Date() })
    .where('user_id', '=', userId)
    .where('dedupe_key', 'in', ids)
    .where('read_at', 'is', null)
    .executeTakeFirst();
  // Metadata fallback — keep writing for compatibility with derived-only /
  // pre-backfill rows that have no durable bom_notification row.
  const meta = (await getUserMetadata(db, userId)) ?? {};
  const existing = Array.isArray(meta['notificationsRead'])
    ? (meta['notificationsRead'] as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const fresh = ids.filter((id) => !existing.includes(id));
  if (!fresh.length) return true;
  meta['notificationsRead'] = [...existing, ...fresh];
  return updateUserMetadata(db, userId, meta);
}

/**
 * Mark all notifications read by advancing the watermark to NOW() and clearing
 * the explicit readIds set (everything is now under the watermark).
 */
export async function markAllNotificationsRead(
  db: Kysely<DB>,
  userId: string,
): Promise<boolean> {
  const meta = (await getUserMetadata(db, userId)) ?? {};
  meta['notificationsReadAt'] = Date.now();
  meta['notificationsRead'] = [];
  const result = await updateUserMetadata(db, userId, meta);
  // Stamp all durable rows so read-state is durable even without metadata.
  await db
    .updateTable('bom_notification')
    .set({ read_at: new Date() })
    .where('user_id', '=', userId)
    .where('read_at', 'is', null)
    .executeTakeFirst();
  return result;
}

// ─── realtime push ────────────────────────────────────────────────────────────

/** Personal socket room a user is auto-joined to on connect (server.ts). */
export function userRoom(userId: string): string {
  return `user:${userId}`;
}

/**
 * Push a freshly-created notification to its recipient's personal socket room.
 * Best-effort and fire-and-forget — never throws into the caller (a socket
 * handler), never blocks the message/reaction ack. The client patches the bell
 * in place (no refetch, no polling) from the `notification_received` event.
 *
 * `targetMessageId` is the message that was replied-to / reacted-to; we resolve
 * its author (the recipient) and skip self-notifications.
 */
export async function pushNotificationForEvent(
  db: Kysely<DB>,
  params: {
    type: NotificationType;
    targetMessageId: string;
    actorId: string;
    reactionKey?: string;
    sourceMessageId?: string; // the child reply message id (for type 'reply')
  },
): Promise<void> {
  try {
    const target = await db
      .selectFrom('messenger_messages')
      .select(['message_id', 'channel_url', 'user_id', 'parent_message_id'])
      .where('message_id', '=', params.targetMessageId)
      .where((eb) => eb.or([eb('is_deleted', 'is', null), eb('is_deleted', '=', 0)]))
      .executeTakeFirst();
    if (!target) return;

    const recipientId = target.user_id;
    if (!recipientId || recipientId === params.actorId) return; // no self-notify

    const actor = await getUser(db, params.actorId);
    const nickname = actor?.nickname ?? 'Someone';

    let id: string;
    let text: string;
    let messageId: string | null;
    if (params.type === 'reply') {
      // Each reply is its own notification — key on the child reply message id
      // to match the derived feed (reply:<replyMessageId>) and to avoid collapsing
      // multiple replies to the same parent into one.
      if (!params.sourceMessageId) {
        console.warn('pushNotificationForEvent: reply event missing sourceMessageId; skipping');
        return;
      }
      id = `reply:${params.sourceMessageId}`;
      text = `${nickname} replied to your comment`;
      messageId = target.message_id;
    } else {
      id = `reaction:${params.targetMessageId}:${params.actorId}:${params.reactionKey ?? ''}`;
      text = `${nickname} reacted to your message`;
      messageId = target.message_id;
    }

    const notif: NotificationDTO = {
      id,
      type: params.type,
      actor,
      channel_url: target.channel_url,
      message_id: messageId,
      text,
      created_at: Date.now(),
      is_read: false,
    };

    await notify(db, {
      userId: recipientId,
      type: params.type,
      actorId: params.actorId,
      dedupeKey: notif.id,
      payload: {
        text: notif.text,
        channel_url: notif.channel_url,
        message_id: notif.message_id,
        actor: notif.actor,
      },
      createdAt: new Date(notif.created_at),
    });
  } catch (err) {
    console.error('pushNotificationForEvent error:', err);
  }
}

/** Persist and push a notification when the recipient is already known. */
export async function pushNotificationToUser(
  db: Kysely<DB>,
  params: {
    userId: string;
    type: 'mention' | 'invite' | 'direct_message';
    actorId: string | null;
    dedupeKey: string;
    channelUrl: string | null;
    messageId: string | null;
    text: string;
  },
): Promise<void> {
  try {
    if (!params.userId || params.userId === params.actorId) return;
    const actor = params.actorId ? await getUser(db, params.actorId) : null;
    await notify(db, {
      userId: params.userId,
      type: params.type,
      actorId: params.actorId,
      dedupeKey: params.dedupeKey,
      payload: {
        text: params.text,
        channel_url: params.channelUrl,
        message_id: params.messageId,
        actor,
      },
    });
  } catch (err) {
    console.error('pushNotificationToUser error:', err);
  }
}
