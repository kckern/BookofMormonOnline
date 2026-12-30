/**
 * messages.ts — Kysely port of Messenger.postMessage/getMessage/getMessages/
 * getThread/getThreadInfo/updateMessage/deleteMessage (src/library/messenger.ts:401-648).
 *
 * Accepts `db: Kysely<DB>` so callers (socket handlers, GraphQL resolvers, tests)
 * supply their own connection — no module-level singleton.
 *
 * `data` field on MessageDTO is assembled as a JSON string exactly as the legacy lib does:
 *   { links?: { [link_type]: link_target[.link_aux] }, highlights?: string[] }
 *
 * thread_info: null when the message has no replies; populated from a single query when
 * it does. most_replies: up to 3 unique repliers in reverse-chronological order (matches
 * legacy — see getThreadInfo in reference).
 *
 * user (UserDTO): loaded via a small local helper so this module has no coupling to
 * users.ts (which Task 1.2 owns). Seam: replace `loadUser` with `import { getUser }
 * from './users.js'` once that module is available; the signature is identical.
 */

import { type Kysely, sql } from 'kysely';
import { nanoid } from 'nanoid';
import type { DB } from '../../codegen/db.js';
import type { MessageDTO, UserDTO, HighlightDTO } from './dto.js';
import { getUsers } from './users.js';
import { legacyRefToVerseIds, legacyToContentRefs, type Reference } from './contentRefs.js';

/**
 * Max length (characters) of a stored message body. The column is TEXT (65535
 * bytes) so this is an abuse/robustness cap at the trust boundary, mirroring the
 * frontend composer cap (MAX_MESSAGE_LENGTH in frontend/webapp/src/models/Utils.js).
 * Server-side defense-in-depth: a non-browser client (mobile/native/script) that
 * bypasses the frontend cap is still bounded here. We truncate rather than reject
 * so a slightly-over message still posts. NOTE: message text is stored RAW (not
 * HTML-escaped) by design — the frontend renderer (ParseMessage) sanitizes at
 * render via DOMPurify; escaping here would double-process and mangle display.
 */
export const MAX_MESSAGE_LENGTH = 2000;

/**
 * Numeric, monotonic message_id (ms-timestamp based, like the legacy Sendbird
 * ids). MUST be numeric: the GraphQL HomeFeedItem.id is a Float and the frontend
 * route is /home/:channelId/:messageId(\d+) — a nanoid string id breaks both, so
 * a freshly-posted message/comment would throw on the feed/thread read.
 * Monotonic bump guarantees uniqueness within the process.
 */
// message_id is varchar(11); existing ids are ≤10-digit numbers. Centiseconds
// (Date.now()/100) is an 11-digit number that fits, stays numeric, and sorts
// after the legacy ids. Monotonic bump guarantees uniqueness within the process.
let _lastMessageTs = 0;
function nextMessageId(): string {
  const ts = Math.floor(Date.now() / 100);
  _lastMessageTs = ts > _lastMessageTs ? ts : _lastMessageTs + 1;
  return String(_lastMessageTs);
}

// ─── Write-path field helpers ─────────────────────────────────────────────────

/**
 * Map postMessage params to the DB insert fields for anchor + content_refs.
 * Exported as a pure helper so it is directly testable without a DB connection.
 */
export function insertRefFields(p: {
  anchor?: string;
  references?: unknown[];
}): { anchor: string | null; content_refs: string | null } {
  return {
    anchor: p.anchor ?? null,
    content_refs: p.references ? JSON.stringify(p.references) : null,
  };
}

/**
 * Re-derive anchor + content_refs from a message's legacy link/highlights, so
 * clients that still send only `link`/`highlights` populate the new model. Only
 * called when the caller did not supply `references` itself. Overwrites only
 * when something is derived, so a post's explicit references (bots) are never
 * wiped by an edit.
 */
async function refreshContentRefs(db: Kysely<DB>, messageId: string): Promise<void> {
  const row = await db
    .selectFrom('messenger_messages')
    .select(['custom_type', 'message', 'link_type', 'link_target', 'link_aux'])
    .where('message_id', '=', messageId)
    .executeTakeFirst();
  if (!row) return;
  const hl = await db
    .selectFrom('messenger_highlights')
    .select('text')
    .where('message_id', '=', messageId)
    .orderBy('ordinal')
    .execute();
  const { anchor, references } = await legacyToContentRefs(
    {
      customType: row.custom_type,
      message: row.message,
      link: { type: row.link_type, target: row.link_target, aux: row.link_aux },
      highlights: hl.map((h) => h.text),
    },
    (slug, ordinal) => legacyRefToVerseIds(db, slug, ordinal),
  );
  if (!references.length) {
    // Nothing derived (e.g. every highlight was cleared): drop stale highlight refs
    // only, so a post's other (explicit) references are left alone.
    const cur = await db
      .selectFrom('messenger_messages')
      .select('content_refs')
      .where('message_id', '=', messageId)
      .executeTakeFirst();
    const raw = cur?.content_refs;
    const existing = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Reference[] | null;
    if (!Array.isArray(existing) || !existing.some((r) => r.role === 'highlight')) return;
    const kept = existing.filter((r) => r.role !== 'highlight');
    await db
      .updateTable('messenger_messages')
      .set({ content_refs: kept.length ? JSON.stringify(kept) : null })
      .where('message_id', '=', messageId)
      .execute();
    return;
  }
  await db
    .updateTable('messenger_messages')
    .set({ content_refs: JSON.stringify(references), ...(anchor ? { anchor } : {}) })
    .where('message_id', '=', messageId)
    .execute();
}

// ─── Data assembly helpers ────────────────────────────────────────────────────

/**
 * Build the `data` JSON string from a Reference[] (content_refs) in the same
 * shape as legacy toMessageDTO:
 *   { links?: { [link_type]: link_target[.link_aux] }, highlights?: string[] }
 *
 * Derives `links` from the FIRST non-highlight ref (at-most-one, matching
 * legacy single-link semantics) and `highlights` from every ref with
 * role:'highlight' and a span.text.  Metadata passthrough (mentions etc.)
 * is merged in first; derived links/highlights always win.
 *
 * Exported so it is directly unit-testable.
 */
export function buildDataString(references: Reference[], metadata?: unknown, legacy?: RawMessage): string {
  // Start from the raw client `data` blob persisted in the metadata column
  // (mentions and any other passthrough keys live here). Link/highlights, which
  // are derived below, are layered on top and win — so messages with no
  // metadata produce a byte-identical string to before (links/highlights only).
  const obj: Record<string, unknown> = {};

  const meta = parseMetadata(metadata);
  if (meta) {
    // Don't echo link/highlights out of metadata — those are owned by the
    // derived values below. Everything else (mentions, future passthrough) rides through.
    for (const [k, v] of Object.entries(meta)) {
      if (k === 'links' || k === 'highlights') continue;
      obj[k] = v;
    }
  }

  // Derive links from the first non-highlight ref (legacy at-most-one semantics).
  let linkKey: string | null = null;
  let linkValue: string | null = null;
  const highlightTexts: string[] = [];

  for (const ref of references) {
    if (ref.role === 'highlight') {
      // Collect highlight text in order.
      if (ref.span?.text !== undefined) {
        highlightTexts.push(ref.span.text);
      }
    } else if (linkKey === null) {
      // First non-highlight ref → the single legacy link entry.
      switch (ref.type) {
        case 'verse':
        case 'legacy_text':
          if (ref.ordinal !== undefined) {
            linkKey = 'text';
            linkValue = String(ref.ordinal);
          }
          break;
        case 'commentary':
          if (ref.id !== undefined) {
            linkKey = 'com';
            linkValue = String(ref.id);
          }
          break;
        case 'image':
          if (ref.id !== undefined) {
            linkKey = 'img';
            linkValue = String(ref.id);
          }
          break;
        case 'section':
          if (ref.id !== undefined) {
            linkKey = 'section';
            linkValue = String(ref.id);
          }
          break;
        case 'fax':
          if (ref.id !== undefined) {
            linkKey = 'fax';
            linkValue = ref.aux ? `${String(ref.id)}.${ref.aux}` : String(ref.id);
          }
          break;
        // person/place/object — no legacy link key; skip.
        default:
          break;
      }
    }
  }

  if (linkKey !== null && linkValue !== null) {
    obj['links'] = { [linkKey]: linkValue };
  } else if (legacy?.link_type && legacy.link_target != null) {
    const suffix = legacy.link_aux ? `.${legacy.link_aux}` : '';
    obj['links'] = { [legacy.link_type]: legacy.link_target + suffix };
  }

  if (highlightTexts.length > 0) {
    obj['highlights'] = highlightTexts;
  }

  return JSON.stringify(obj);
}

/**
 * Parse the messenger_messages.metadata column (mysql2 may hand back a JSON
 * column already-parsed as an object, or as a string). Returns a plain object
 * or null. Never throws.
 */
function parseMetadata(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** Aggregate raw reaction rows into the MessageDTO.reactions shape. */
function aggregateReactions(
  reactions: { reaction_key: string; user_id: string }[],
): { key: string; user_ids: string[] }[] {
  const map: Record<string, string[]> = {};
  for (const r of reactions) {
    if (!map[r.reaction_key]) map[r.reaction_key] = [];
    map[r.reaction_key]!.push(r.user_id);
  }
  return Object.entries(map).map(([key, user_ids]) => ({ key, user_ids }));
}

// ─── Internal row type ────────────────────────────────────────────────────────

type RawMessage = {
  message_id: string;
  channel_url: string;
  user_id: string;
  message_type: 'MESG' | 'FILE' | 'ADMN';
  message: string;
  custom_type: string | null;
  metadata: unknown;
  link_type: string | null;
  link_target: string | null;
  link_aux: string | null;
  anchor: string | null;
  content_refs: unknown;
  parent_message_id: string | null;
  is_deleted: number | null;
  created_at: Date | null;
  updated_at: Date | null;
};

/**
 * Normalise the `content_refs` DB column value into a Reference[].
 *
 * mysql2 may hand back the JSON column already parsed (array) or as a raw
 * JSON string. Handles both, plus null/undefined and invalid JSON gracefully.
 * Exported so it is directly testable without a DB connection.
 */
export function parseContentRefs(raw: unknown): import('./dto.js').MessageDTO['references'] {
  if (raw == null) return [];
  let val: unknown = raw;
  if (typeof raw === 'string') {
    try {
      val = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return Array.isArray(val) ? (val as import('./dto.js').MessageDTO['references']) : [];
}

/**
 * Assemble many MessageDTOs with a CONSTANT number of queries, no matter how many
 * messages are passed: one bulk fetch each for highlights, reactions, and thread
 * replies (all keyed by `message_id IN (...)`), plus a single getUsers() for every
 * author + replier. The previous per-message assembler fired 4-7 of its OWN queries
 * (user + highlights + reactions + thread-info, plus a loadUser per replier), which
 * multiplied catastrophically when getMessages was called per-channel across a feed
 * (~50 channels × 30 messages × ~7 ≈ 10k queries). This collapses that to ~5.
 *
 * Authors/repliers come from getUsers(), so human display names resolve from
 * bom_user.name + the derived avatar (the thin-row coalesce) here too.
 */
async function assembleMessages(db: Kysely<DB>, msgs: RawMessage[]): Promise<MessageDTO[]> {
  if (msgs.length === 0) return [];
  const messageIds = msgs.map((m) => m.message_id);

  const [reactionRows, replyRows] = await Promise.all([
    db
      .selectFrom('messenger_reactions')
      .select(['message_id', 'reaction_key', 'user_id'])
      .where('message_id', 'in', messageIds)
      .execute(),
    db
      .selectFrom('messenger_messages')
      .select(['parent_message_id', 'user_id', 'message_id', 'channel_url'])
      .where('parent_message_id', 'in', messageIds)
      .where(eb => eb.or([eb('is_deleted', 'is', null), eb('is_deleted', '=', 0)]))
      .orderBy('created_at', 'asc')
      .execute(),
  ]);

  const reactionsByMsg = new Map<string, { reaction_key: string; user_id: string }[]>();
  for (const r of reactionRows) {
    const arr = reactionsByMsg.get(r.message_id) ?? [];
    arr.push({ reaction_key: r.reaction_key, user_id: r.user_id });
    reactionsByMsg.set(r.message_id, arr);
  }

  // Replies grouped by parent, preserving chronological order.
  const channels = new Map(msgs.map(row => [row.message_id, row.channel_url]));
  const repliersByParent = new Map<string, typeof replyRows>();
  for (const r of replyRows) {
    if (!r.parent_message_id || channels.get(r.parent_message_id) !== r.channel_url) continue;
    const arr = repliersByParent.get(r.parent_message_id) ?? [];
    arr.push(r);
    repliersByParent.set(r.parent_message_id, arr);
  }

  // most_replies = up to 3 unique repliers, reverse-chronological (legacy semantics).
  const mostRepliersByParent = new Map<string, string[]>();
  const userIds = new Set<string>();
  for (const m of msgs) userIds.add(m.user_id);
  for (const [parent, repliers] of repliersByParent) {
    const seen = new Set<string>();
    const top: string[] = [];
    for (let i = repliers.length - 1; i >= 0 && top.length < 3; i--) {
      const id = repliers[i]!.user_id;
      if (!seen.has(id)) {
        seen.add(id);
        top.push(id);
        userIds.add(id);
      }
    }
    mostRepliersByParent.set(parent, top);
  }

  // Single batched user fetch (coalesces nickname/avatar from bom_user).
  const users = await getUsers(db, [...userIds]);
  const userMap = new Map(users.map((u) => [u.user_id, u]));

  return msgs.map((m) => {
    const repliers = repliersByParent.get(m.message_id);
    const threadInfo =
      repliers && repliers.length > 0
        ? {
            reply_count: repliers.length,
            reply_ids: repliers.map(reply => reply.message_id),
            most_replies: (mostRepliersByParent.get(m.message_id) ?? [])
              .map((id) => userMap.get(id))
              .filter((u): u is UserDTO => !!u),
          }
        : null;
    return {
      message_id: m.message_id,
      channel_url: m.channel_url,
      user: userMap.get(m.user_id) ?? null,
      message_type: m.message_type,
      message: m.message,
      custom_type: m.custom_type ?? '',
      data: buildDataString(parseContentRefs(m.content_refs), m.metadata, m),
      anchor: m.anchor ?? null,
      references: parseContentRefs(m.content_refs),
      parent_message_id: m.parent_message_id ?? null,
      thread_info: threadInfo,
      reactions: aggregateReactions(reactionsByMsg.get(m.message_id) ?? []),
      created_at: m.created_at ? new Date(m.created_at).getTime() : Date.now(),
      updated_at: m.updated_at ? new Date(m.updated_at).getTime() : Date.now(),
    };
  });
}

// ─── getMessage ───────────────────────────────────────────────────────────────

/**
 * Load a single MessageDTO by (channelUrl, messageId).
 * Returns null if the message doesn't exist or is soft-deleted (is_deleted = 1).
 */
export async function getMessage(
  db: Kysely<DB>,
  channelUrl: string,
  messageId: string,
): Promise<MessageDTO | null> {
  const msg = await db
    .selectFrom('messenger_messages')
    .selectAll()
    .where('message_id', '=', messageId)
    .where('channel_url', '=', channelUrl)
    .executeTakeFirst();

  // Treat is_deleted = 1 as gone; NULL or 0 = present
  if (!msg || msg.is_deleted === 1) return null;

  const [dto] = await assembleMessages(db, [msg as RawMessage]);
  return dto ?? null;
}

// ─── postMessage ──────────────────────────────────────────────────────────────

/**
 * Insert a new message (and optional highlights), touch the channel updated_at,
 * then return the fully-assembled MessageDTO.
 */
export async function postMessage(
  db: Kysely<DB>,
  params: {
    channelUrl: string;
    userId: string;
    message: string;
    messageType?: 'MESG' | 'FILE' | 'ADMN';
    customType?: string;
    link?: { type: string; target: string; aux?: string };
    highlights?: string[];
    metadata?: Record<string, unknown>;
    /**
     * Raw client `data` JSON string (SendBird sendUserMessage passthrough —
     * carries mentions: { mentionedUserIds, mentionType }, plus any future keys).
     * Persisted into the metadata column and merged back into MessageDTO.data on
     * read. The link/highlights keys, if present here, are ignored on read-back
     * (those are owned by the dedicated columns).
     */
    data?: string;
    parentMessageId?: string;
    anchor?: string;
    references?: import('./contentRefs.js').Reference[];
  },
): Promise<MessageDTO> {
  // Server-side trust boundary: reject empty/whitespace-only bodies and cap
  // length (defense-in-depth for non-browser clients that skip the UI cap).
  if (typeof params.message !== 'string' || params.message.trim().length === 0) {
    throw new Error('postMessage: message body must be a non-empty string');
  }
  if (params.message.length > MAX_MESSAGE_LENGTH) {
    params.message = params.message.slice(0, MAX_MESSAGE_LENGTH);
  }

  const messageId = nextMessageId();

  // Fold the raw client `data` blob and the structured `metadata` param into one
  // object stored in the metadata column (data first, metadata wins on conflict).
  const metadataObj: Record<string, unknown> = { ...(parseMetadata(params.data) ?? {}) };
  if (params.metadata) Object.assign(metadataObj, params.metadata);
  const metadataJson = Object.keys(metadataObj).length ? JSON.stringify(metadataObj) : null;

  await db
    .insertInto('messenger_messages')
    .values({
      message_id: messageId,
      channel_url: params.channelUrl,
      user_id: params.userId,
      message_type: params.messageType ?? 'MESG',
      message: params.message,
      custom_type: params.customType ?? '',
      link_type: params.link?.type ?? null,
      link_target: params.link?.target ?? null,
      link_aux: params.link?.aux ?? null,
      metadata: metadataJson,
      parent_message_id: params.parentMessageId ?? null,
      ...insertRefFields({ anchor: params.anchor, references: params.references }),
    })
    .execute();

  if (params.highlights?.length) {
    const highlightRows = params.highlights.map((text, i) => ({
      id: nanoid(11),
      message_id: messageId,
      ordinal: i,
      text,
    }));
    await db.insertInto('messenger_highlights').values(highlightRows).execute();
  }

  // Legacy-shaped post (link/highlights, no references): fill content_refs too.
  if (params.references === undefined && (params.link || params.highlights?.length)) {
    await refreshContentRefs(db, messageId);
  }

  // Touch channel updated_at (mirrors legacy)
  await db
    .updateTable('messenger_channels')
    .set({ updated_at: new Date() })
    .where('channel_url', '=', params.channelUrl)
    .execute();

  const msg = await getMessage(db, params.channelUrl, messageId);
  if (!msg) {
    throw new Error(`postMessage: failed to reload message ${messageId} after insert`);
  }
  return msg;
}

// ─── getMessages ──────────────────────────────────────────────────────────────

/**
 * Paginated channel history (top-level messages only by default).
 */
export async function getMessages(
  db: Kysely<DB>,
  channelUrl: string,
  options: {
    before?: string;
    limit?: number;
    includeReplies?: boolean;
    /** Filter by custom_type in SQL (e.g. page-scoped study comments keyed by
     *  page slug). Without this, page comments older than the channel's most
     *  recent `limit` messages are unreachable. */
    customTypes?: string[];
  } = {},
): Promise<MessageDTO[]> {
  let query = db
    .selectFrom('messenger_messages')
    .selectAll()
    .where('channel_url', '=', channelUrl)
    .where((eb) => eb.or([eb('is_deleted', 'is', null), eb('is_deleted', '=', 0)]));

  if (!options.includeReplies) {
    query = query.where('parent_message_id', 'is', null);
  }

  if (options.customTypes && options.customTypes.length > 0) {
    query = query.where('custom_type', 'in', options.customTypes);
  }

  const numericId = sql<string>`LPAD(message_id, 11, '0')`;
  if (options.before != null) {
    const beforeMsg = await db
      .selectFrom('messenger_messages')
      .select(['created_at', numericId.as('cursor')])
      .where('channel_url', '=', channelUrl)
      .where('message_id', '=', options.before)
      .executeTakeFirst();
    if (!beforeMsg) return [];
    query = query.where(eb => eb.or([
      eb('created_at', '<', beforeMsg.created_at),
      eb.and([eb('created_at', '=', beforeMsg.created_at), eb(numericId, '<', beforeMsg.cursor)]),
    ]));
  }

  const rows = await query
    .orderBy('created_at', 'desc')
    .orderBy(numericId, 'desc')
    .limit(options.limit ?? 30)
    .execute();

  return assembleMessages(db, rows as RawMessage[]);
}

// ─── getMessagesForChannels (batched, multi-channel) ──────────────────────────

/**
 * Fetch the latest `limitPerChannel` messages for MANY channels in ONE windowed
 * query (ROW_NUMBER per channel), then assemble them all in a single batched pass.
 * Returns a Map channel_url → MessageDTO[] (newest-first per channel).
 *
 * Replaces the homefeed/channel-list pattern of calling getMessages() once per
 * channel (N round-trips → a single windowed query + ~5 bulk-assembly queries).
 */
export async function getMessagesForChannels(
  db: Kysely<DB>,
  channelUrls: string[],
  limitPerChannel = 30,
  includeReplies = false,
): Promise<Map<string, MessageDTO[]>> {
  const result = new Map<string, MessageDTO[]>();
  if (channelUrls.length === 0) return result;

  const replyFilter = includeReplies ? sql`` : sql`AND parent_message_id IS NULL`;
  const rows = (
    await sql<RawMessage>`
      SELECT message_id, channel_url, user_id, message_type, message, custom_type,
             metadata, anchor, content_refs,
             parent_message_id, is_deleted, created_at, updated_at
      FROM (
        SELECT m.*, ROW_NUMBER() OVER (
                 PARTITION BY channel_url ORDER BY created_at DESC, message_id DESC
               ) AS rn
        FROM messenger_messages m
        WHERE channel_url IN (${sql.join(channelUrls)})
          AND (is_deleted IS NULL OR is_deleted = 0) ${replyFilter}
      ) ranked
      WHERE rn <= ${limitPerChannel}
    `.execute(db)
  ).rows;

  const dtos = await assembleMessages(db, rows as RawMessage[]); // ONE batched assembly for every channel
  for (const d of dtos) {
    const arr = result.get(d.channel_url) ?? [];
    arr.push(d);
    result.set(d.channel_url, arr);
  }
  // Preserve newest-first ordering per channel (ROW_NUMBER already ordered DESC).
  return result;
}

// ─── getThread ────────────────────────────────────────────────────────────────

/**
 * Return all non-deleted replies to a parent message, oldest-first.
 */
export async function getThread(
  db: Kysely<DB>,
  parentMessageId: string,
): Promise<MessageDTO[]> {
  const rows = await db
    .selectFrom('messenger_messages')
    .selectAll()
    .where('parent_message_id', '=', parentMessageId)
    .where('channel_url', '=', db.selectFrom('messenger_messages as root')
      .select('root.channel_url').where('root.message_id', '=', parentMessageId)
      .where(eb => eb.or([eb('root.is_deleted', 'is', null), eb('root.is_deleted', '=', 0)])))
    .where((eb) => eb.or([eb('is_deleted', 'is', null), eb('is_deleted', '=', 0)]))
    .orderBy('created_at', 'asc')
    .execute();

  // Thread replies don't get thread_info of their own (matches legacy: null)
  return assembleMessages(db, rows as RawMessage[]);
}

// ─── updateMessage ────────────────────────────────────────────────────────────

/**
 * Update message fields and/or replace highlights.
 * Only provided fields are updated (partial update semantics).
 * Returns the refreshed MessageDTO, or null if the message doesn't exist.
 */
export async function updateMessage(
  db: Kysely<DB>,
  channelUrl: string,
  messageId: string,
  params: {
    message?: string;
    customType?: string;
    link?: { type: string; target: string; aux?: string };
    highlights?: string[];
    metadata?: Record<string, unknown>;
  },
): Promise<MessageDTO | null> {
  const updateData: Record<string, unknown> = {};
  if (params.message !== undefined) updateData['message'] = params.message;
  if (params.customType !== undefined) updateData['custom_type'] = params.customType;
  if (params.link) {
    updateData['link_type'] = params.link.type;
    updateData['link_target'] = params.link.target;
    updateData['link_aux'] = params.link.aux ?? null;
  }
  if (params.metadata !== undefined) {
    updateData['metadata'] = JSON.stringify(params.metadata);
  }

  if (Object.keys(updateData).length > 0) {
    await db
      .updateTable('messenger_messages')
      .set(updateData)
      .where('message_id', '=', messageId)
      .where('channel_url', '=', channelUrl)
      .execute();
  }

  if (params.highlights !== undefined) {
    await db
      .deleteFrom('messenger_highlights')
      .where('message_id', '=', messageId)
      .execute();
    if (params.highlights.length > 0) {
      const highlightRows = params.highlights.map((text, i) => ({
        id: nanoid(11),
        message_id: messageId,
        ordinal: i,
        text,
      }));
      await db.insertInto('messenger_highlights').values(highlightRows).execute();
    }
  }

  if (params.link || params.highlights !== undefined) await refreshContentRefs(db, messageId);

  return getMessage(db, channelUrl, messageId);
}

// ─── deleteMessage ────────────────────────────────────────────────────────────

/**
 * Soft-delete a message (is_deleted = 1). Returns true if a row was updated.
 */
export async function deleteMessage(
  db: Kysely<DB>,
  channelUrl: string,
  messageId: string,
): Promise<boolean> {
  const result = await db
    .updateTable('messenger_messages')
    .set({ is_deleted: 1 })
    .where('message_id', '=', messageId)
    .where('channel_url', '=', channelUrl)
    .execute();

  // Kysely UpdateResult.numUpdatedRows is BigInt
  return Number(result[0]?.numUpdatedRows ?? 0) > 0;
}

// ─── purgeDeletedMessages ─────────────────────────────────────────────────────

/**
 * Hard-delete soft-deleted messages (is_deleted = 1) whose created_at is older
 * than `olderThanDays` days. Only ever touches already-soft-deleted rows — live
 * messages (is_deleted IS NULL or 0) are never affected.
 *
 * Returns the number of rows hard-deleted. Callers should check before logging
 * so zero-count runs stay quiet.
 *
 * Note: associated highlights and reactions are left for the DB's ON DELETE
 * CASCADE (messenger_highlights.message_id and messenger_reactions.message_id
 * both have FK → messenger_messages with CASCADE). If FKs are not enforced in
 * the schema, orphaned rows are benign but callers may want to add cleanup.
 */
export async function purgeDeletedMessages(
  db: Kysely<DB>,
  olderThanDays: number,
): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
  const result = await db
    .deleteFrom('messenger_messages')
    .where('is_deleted', '=', 1)
    .where('created_at', '<', cutoff)
    .executeTakeFirst();
  return Number(result.numDeletedRows);
}

// ─── getHighlights (convenience export) ──────────────────────────────────────

/**
 * Return raw highlights for a message as HighlightDTOs.
 * Useful for callers that need just the highlights without the full MessageDTO.
 */
export async function getHighlights(
  db: Kysely<DB>,
  messageId: string,
): Promise<HighlightDTO[]> {
  const rows = await db
    .selectFrom('messenger_highlights')
    .selectAll()
    .where('message_id', '=', messageId)
    .orderBy('ordinal', 'asc')
    .execute();

  return rows.map((r) => ({
    id: r.id,
    message_id: r.message_id,
    ordinal: Number(r.ordinal),
    text: r.text,
  }));
}
