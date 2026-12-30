/**
 * Study-group "member started studying" notifications.
 * Spec: docs/specs/2026-11-30-studying-notifications.md (§5). Plan: docs/plans/2026-11-30-studying-notifications.md.
 *
 * Trigger: the `log` mutation (key='block', resolved registered user) calls
 * produceStudyNotifications() fire-and-forget. Recipients are the other joined,
 * human members of the actor's eligible groups (private only by default; open
 * groups never), who have study alerts on and have not muted that group. At most
 * one item per (recipient, actor, UTC day): dedupe_key study:<actorId>:<day> on
 * the existing unique (user_id, dedupe_key) key, plus an in-process day memo so
 * the log hot path pays nothing after an actor's first block of the day.
 *
 * Preferences live in messenger_users.metadata.studyAlerts and are written only
 * through the guarded setStudyAlertPreferences mutation (resolvers/studyAlerts.ts).
 */
import type { Kysely } from 'kysely';
import type { DB } from '../../codegen/db.js';
import { env } from '../config/env.js';
import { md5 } from '../auth/identity.js';
import { getUser } from '../messaging/users.js';
import { notifyMany } from './notify.js';
import { utcDay } from './coalesce.js';

// ─── Preferences ──────────────────────────────────────────────────────────────

export interface StudyAlertPrefs {
  /** Let my eligible groups know when I start studying. Default OFF (decision D2). */
  share: boolean;
  /** Notify me when group members start studying. Default ON, in-app only. */
  receive: boolean;
  /** channel_urls whose study alerts I muted. */
  mutedGroups: string[];
  /** The one-time share opt-in prompt was answered (either way). */
  prompted: boolean;
}

export const DEFAULT_STUDY_PREFS: Readonly<StudyAlertPrefs> = Object.freeze({
  share: false,
  receive: true,
  mutedGroups: [],
  prompted: false,
});

export function parseMetadata(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const v = JSON.parse(raw) as unknown;
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

/** Read studyAlerts from a messenger_users.metadata value, applying the defaults field by field. */
export function readStudyPrefs(metadata: unknown): StudyAlertPrefs {
  const raw = parseMetadata(metadata)['studyAlerts'];
  const p = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    share: typeof p['share'] === 'boolean' ? p['share'] : DEFAULT_STUDY_PREFS.share,
    receive: typeof p['receive'] === 'boolean' ? p['receive'] : DEFAULT_STUDY_PREFS.receive,
    mutedGroups: Array.isArray(p['mutedGroups'])
      ? [...new Set((p['mutedGroups'] as unknown[]).filter((x): x is string => typeof x === 'string' && x.length > 0))]
      : [],
    prompted: typeof p['prompted'] === 'boolean' ? p['prompted'] : DEFAULT_STUDY_PREFS.prompted,
  };
}

/** A messenger user is a bot when is_bot is set OR metadata.isBot is true (metadata is the source of truth). */
export function isBotRow(row: { is_bot?: number | null; metadata?: unknown }): boolean {
  return Number(row.is_bot ?? 0) === 1 || parseMetadata(row.metadata)['isBot'] === true;
}

// ─── Pure recipient resolution ────────────────────────────────────────────────

export const MAX_STUDY_GROUP_HUMANS = 50;

export interface StudyActor {
  userId: string;
  isBot: boolean;
  prefs: StudyAlertPrefs;
}
export interface StudyGroup {
  channelUrl: string;
  customType: string;
}
export interface StudyMember {
  channelUrl: string;
  userId: string;
  isBot: boolean;
  prefs: StudyAlertPrefs;
}
export interface StudyContext {
  actor: StudyActor;
  /** Groups the actor has joined (any type; filtering happens here). */
  groups: StudyGroup[];
  /** Joined members of those groups, including the actor and bots. */
  members: StudyMember[];
}
export interface StudyRecipient {
  recipientId: string;
  channelUrl: string;
}

/** Eligible group types from config. 'open' is never eligible (spec §3.4), whatever the config says. */
export function eligibleGroupTypes(csv: string = env.STUDY_NOTIFICATION_GROUP_TYPES): string[] {
  const allowed = new Set(['private', 'public']);
  return [...new Set(csv.split(',').map((s) => s.trim().toLowerCase()).filter((t) => allowed.has(t)))];
}

/**
 * Who gets an item for this actor's study event. Pure: applies every rule of spec
 * §5.1 (2–4) and §5.4. A recipient sharing several groups with the actor gets ONE
 * item, attributed to the first eligible group by channel_url order.
 */
export function studyRecipients(
  ctx: StudyContext,
  opts: { groupTypes?: string[]; maxGroupHumans?: number } = {},
): StudyRecipient[] {
  const types = new Set(opts.groupTypes ?? eligibleGroupTypes());
  types.delete('open');
  const maxHumans = opts.maxGroupHumans ?? MAX_STUDY_GROUP_HUMANS;
  const { actor } = ctx;
  if (!actor.userId || actor.isBot || !actor.prefs.share) return [];

  const byGroup = new Map<string, StudyMember[]>();
  for (const m of ctx.members) {
    const list = byGroup.get(m.channelUrl) ?? [];
    list.push(m);
    byGroup.set(m.channelUrl, list);
  }

  const groups = [...ctx.groups]
    .filter((g) => types.has(String(g.customType).toLowerCase()))
    .sort((a, b) => (a.channelUrl < b.channelUrl ? -1 : a.channelUrl > b.channelUrl ? 1 : 0));

  const out: StudyRecipient[] = [];
  const seen = new Set<string>();
  for (const g of groups) {
    const members = byGroup.get(g.channelUrl) ?? [];
    // The actor must really be a joined member of this group.
    if (!members.some((m) => m.userId === actor.userId)) continue;
    const humans = members.filter((m) => !m.isBot);
    if (humans.length > maxHumans) continue; // safety cap
    for (const m of humans) {
      if (m.userId === actor.userId || seen.has(m.userId)) continue;
      if (!m.prefs.receive || m.prefs.mutedGroups.includes(g.channelUrl)) continue;
      seen.add(m.userId);
      out.push({ recipientId: m.userId, channelUrl: g.channelUrl });
    }
  }
  return out;
}

// ─── Copy ─────────────────────────────────────────────────────────────────────

/** Single-item text (English, rendered at write time like the other types). */
export function studyText(nickname: string | null | undefined, pageTitle: string | null | undefined): string {
  const who = nickname?.trim() || 'Someone';
  const what = pageTitle?.trim();
  return what ? `${who} started studying ${what}` : `${who} started studying`;
}

export function studyDedupeKey(actorId: string, day: string): string {
  return `study:${actorId}:${day}`;
}

// ─── Bulk loading (constant number of queries, never per recipient) ─────────

export async function loadStudyContext(
  db: Kysely<DB>,
  username: string,
  groupTypes: string[] = eligibleGroupTypes(),
): Promise<(StudyContext & { nickname: string }) | null> {
  const actorId = md5(username);
  const actorRow = await db
    .selectFrom('messenger_users')
    .select(['user_id', 'nickname', 'is_bot', 'metadata'])
    .where('user_id', '=', actorId)
    .executeTakeFirst();
  if (!actorRow) return null;
  const actor: StudyActor = { userId: actorRow.user_id, isBot: isBotRow(actorRow), prefs: readStudyPrefs(actorRow.metadata) };
  const base = { actor, nickname: actorRow.nickname, groups: [], members: [] };
  // Nothing to send: skip the membership queries entirely.
  if (actor.isBot || !actor.prefs.share) return base;
  const types = groupTypes.filter((t) => t !== 'open') as Array<'private' | 'public'>;
  if (!types.length) return base;

  const groupRows = await db
    .selectFrom('messenger_members')
    .innerJoin('messenger_channels', 'messenger_channels.channel_url', 'messenger_members.channel_url')
    .select(['messenger_members.channel_url as channel_url', 'messenger_channels.custom_type as custom_type'])
    .where('messenger_members.user_id', '=', actorId)
    .where('messenger_members.state', '=', 'joined')
    .where('messenger_channels.custom_type', 'in', types)
    .execute();
  if (!groupRows.length) return base;

  const memberRows = await db
    .selectFrom('messenger_members')
    .innerJoin('messenger_users', 'messenger_users.user_id', 'messenger_members.user_id')
    .select([
      'messenger_members.channel_url as channel_url',
      'messenger_members.user_id as user_id',
      'messenger_users.is_bot as is_bot',
      'messenger_users.metadata as metadata',
    ])
    .where('messenger_members.channel_url', 'in', groupRows.map((g) => g.channel_url))
    .where('messenger_members.state', '=', 'joined')
    .execute();

  return {
    ...base,
    groups: groupRows.map((g) => ({ channelUrl: g.channel_url, customType: String(g.custom_type) })),
    members: memberRows.map((m) => ({
      channelUrl: m.channel_url,
      userId: m.user_id,
      isBot: isBotRow(m),
      prefs: readStudyPrefs(m.metadata),
    })),
  };
}

/** Page title for a block slug like "alma-32/4" or "alma/alma-32/4". One lookup; null on a miss. */
export async function resolveStudyPageTitle(db: Kysely<DB>, blockSlug: string): Promise<string | null> {
  const pageSlug = String(blockSlug ?? '').replace(/\/\d+$/, '').split('/').pop() ?? '';
  if (!pageSlug) return null;
  try {
    const row = await db
      .selectFrom('bom_slug')
      .innerJoin('bom_page', 'bom_page.guid', 'bom_slug.link')
      .select('bom_page.title')
      .where('bom_slug.slug', '=', pageSlug)
      .executeTakeFirst();
    return row?.title?.trim() || null;
  } catch {
    return null;
  }
}

// ─── In-process day memo ──────────────────────────────────────────────────────

const MEMO_MAX = 10_000;
let memoDay = '';
const memo = new Set<string>();

/** True when this actor already ran today (and records it otherwise). Bounded, cleared on day rollover. */
function seenToday(actorId: string, day: string): boolean {
  if (day !== memoDay) { memo.clear(); memoDay = day; }
  if (memo.has(actorId)) return true;
  if (memo.size >= MEMO_MAX) memo.clear();
  memo.add(actorId);
  return false;
}

/** Forget an actor's memo entry (e.g. they just turned sharing on, so today's next block may notify). */
export function forgetStudyMemo(actorId: string): void {
  memo.delete(actorId);
}

/** Test hook. */
export function resetStudyMemo(): void {
  memo.clear();
  memoDay = '';
}

// ─── Producer ─────────────────────────────────────────────────────────────────

export interface ProduceStudyInput {
  /** bom_user.user (username) of the reader. */
  username: string;
  /** The `val` the client logged for key='block' (block slug). */
  blockSlug: string;
  now?: Date;
  /** Override the env flag (tests). */
  enabled?: boolean;
  groupTypes?: string[];
}

export type ProduceStudyResult =
  | { status: 'disabled' | 'memo' | 'no-actor' | 'no-recipients' }
  | { status: 'sent'; recipients: StudyRecipient[]; failed: number };

/**
 * Fire-and-forget from `log`. Never throws into the caller (the caller still
 * attaches a .catch as a second guard).
 */
export async function produceStudyNotifications(
  db: Kysely<DB>,
  input: ProduceStudyInput,
): Promise<ProduceStudyResult> {
  const enabled = input.enabled ?? env.STUDY_NOTIFICATIONS_ENABLED;
  if (!enabled || !input.username) return { status: 'disabled' };
  const now = input.now ?? new Date();
  const day = utcDay(now);
  const actorId = md5(input.username);
  if (seenToday(actorId, day)) return { status: 'memo' };

  try {
    const groupTypes = input.groupTypes ?? eligibleGroupTypes();
    const ctx = await loadStudyContext(db, input.username, groupTypes);
    if (!ctx) return { status: 'no-actor' };
    const recipients = studyRecipients(ctx, { groupTypes });
    if (!recipients.length) return { status: 'no-recipients' };

    const [title, actor] = await Promise.all([
      resolveStudyPageTitle(db, input.blockSlug),
      getUser(db, ctx.actor.userId).catch(() => null),
    ]);
    const text = studyText(actor?.nickname ?? ctx.nickname, title);

    // Recipients are attributed to different groups, so fan out per channel.
    const byChannel = new Map<string, string[]>();
    for (const r of recipients) {
      const list = byChannel.get(r.channelUrl) ?? [];
      list.push(r.recipientId);
      byChannel.set(r.channelUrl, list);
    }
    let failed = 0;
    for (const [channelUrl, userIds] of byChannel) {
      const res = await notifyMany(db, {
        userIds,
        type: 'study',
        actorId: ctx.actor.userId,
        dedupeKey: studyDedupeKey(ctx.actor.userId, day),
        payload: { text, channel_url: channelUrl, message_id: null, actor },
        createdAt: now,
      });
      failed += res.failed;
    }
    return { status: 'sent', recipients, failed };
  } catch (error) {
    // Let a later block today retry after a transient failure.
    forgetStudyMemo(actorId);
    console.error('[study-notifications] producer failed:', error);
    return { status: 'no-recipients' };
  }
}
