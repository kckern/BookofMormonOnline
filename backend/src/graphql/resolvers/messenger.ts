/**
 * messenger* resolvers — tasks 3 + 4 of docs/plans/2026-06-10-messenger-graphql-surface.md
 * Task 3: READ resolvers (Query block + field resolvers)
 * Task 4: WRITE resolvers (Mutation block — channel/user/member ops with RealtimeBus fan-out)
 */

import type { Resolvers } from '../../../codegen/graphql.js';
import type { AppContext } from '../context.js';
import { md5 } from '../../auth/identity.js';
import { countChat } from '../../realtime/studyChatStats.js';
import { isProfileUpdate, getUsers, updateUserNickname, updateUserProfileUrl, updateUserMetadata } from '../../messaging/users.js';
import { getChannel, getMyChannels, getMyDMs, createChannel, updateChannelMetadataKey } from '../../messaging/channels.js';
import {
  getChannelMembers,
  getMembership,
  addUserToChannel,
  removeUserFromChannel,
  removeUserFromChannelUnlessBanned,
  deleteMembershipRowInState,
  setMemberMuted,
  canUserInvite,
  banUserFromChannel,
  unbanUserFromChannel,
  acceptChannelInvitation,
} from '../../messaging/members.js';
import { getMessages, getMessage, getThread } from '../../messaging/messages.js';
import { getPageComments } from '../../messaging/pagecomments.js';
import {
  getNotifications,
  getNotificationOverflow,
  getUnreadNotificationCount,
  markNotificationRead,
  markAllNotificationsRead,
  pushNotificationToUser,
} from '../../messaging/notifications.js';
import { channelRoom, withAdmission } from '../../realtime/rooms.js';
import { getBus } from '../../realtime/RealtimeBus.js';
import { isDuplicateKeyError } from '../../data/errors.js';
import type { MessageDTO } from '../../messaging/dto.js';
import { canShareActivity, getChannelAccess, projectChannelForViewer } from '../../messaging/policy.js';

// ─── Auth helper ──────────────────────────────────────────────────────────────

/**
 * Resolve the acting messenger user_id from ctx.auth.
 * ctx.auth.userId is the bom_user username; md5() of that is the messenger user_id.
 * Returns null when unauthenticated.
 */
async function resolveActingUserId(ctx: AppContext): Promise<string | null> {
  return ctx.auth ? md5(ctx.auth.userId) : null;
}

/**
 * Gate a channel-admin action on the bearer user being an OPERATOR of the channel.
 * Returns the acting user_id when authorized, else null. Channel-admin mutations
 * (rename, role change, remove member) must not be open to any authenticated user.
 */
async function requireOperator(ctx: AppContext, channelUrl: string): Promise<string | null> {
  const actingUserId = await resolveActingUserId(ctx);
  if (!actingUserId) return null;
  const members = await getChannelMembers(ctx.db, channelUrl);
  const isOperator = members.some(
    (m) => m.user_id === actingUserId && m.role === 'operator' && m.state === 'joined',
  );
  return isOperator ? actingUserId : null;
}

async function channelOwner(ctx: AppContext, channelUrl: string): Promise<string | null> {
  try {
    const row = await ctx.db.selectFrom('messenger_channel_policy').select('owner_user_id')
      .where('channel_url', '=', channelUrl).executeTakeFirst();
    return row?.owner_user_id ?? null;
  } catch (error) {
    const candidate = error as { code?: string; errno?: number };
    if (candidate?.code === 'ER_NO_SUCH_TABLE' || candidate?.errno === 1146) return null;
    throw error;
  }
}

/**
 * Resolve the acting user and require any client-supplied userId to target SELF.
 * Returns the acting user_id when authorized (arg absent, or equal to the actor);
 * null when unauthenticated or the arg names a different user. Stops the
 * "act on behalf of an arbitrary userId" class of bug.
 */
async function requireSelf(ctx: AppContext, argUserId?: string | null): Promise<string | null> {
  const actingUserId = await resolveActingUserId(ctx);
  if (!actingUserId) return null;
  if (argUserId != null && argUserId !== actingUserId) return null;
  return actingUserId;
}

async function visibleMessengerUserIds(
  ctx: AppContext,
  actingUserId: string,
  requested: string[],
): Promise<Set<string>> {
  const wanted = [...new Set(requested.filter(Boolean))];
  if (!wanted.length) return new Set();
  const bots = await ctx.db.selectFrom('messenger_users').select('user_id')
    .where('user_id', 'in', wanted).where('is_bot', '=', 1).execute();
  const shared = await ctx.db.selectFrom('messenger_members as mine')
    .innerJoin('messenger_members as theirs', 'theirs.channel_url', 'mine.channel_url')
    .select('theirs.user_id')
    .where('mine.user_id', '=', actingUserId).where('mine.state', '=', 'joined')
    .where('theirs.user_id', 'in', wanted).where('theirs.state', '=', 'joined').execute();
  return new Set([actingUserId, ...bots.map((row) => row.user_id), ...shared.map((row) => row.user_id)]);
}

// ─── link_type / link_target extraction from data JSON ───────────────────────

/**
 * The MessageDTO packs link_type/link_target into a `data` JSON string:
 *   { links?: { [link_type]: "link_target[.link_aux]" }, … }
 * The SDL exposes link_type and link_target as top-level fields — extract them here.
 */
function extractLinkType(msg: MessageDTO): string | null {
  if (!msg.data) return null;
  try {
    const parsed = JSON.parse(msg.data) as Record<string, unknown>;
    const links = parsed['links'];
    if (links && typeof links === 'object') {
      const keys = Object.keys(links);
      return keys[0] ?? null;
    }
  } catch {
    // ignore malformed data
  }
  return null;
}

function extractLinkTarget(msg: MessageDTO): string | null {
  if (!msg.data) return null;
  try {
    const parsed = JSON.parse(msg.data) as Record<string, unknown>;
    const links = parsed['links'];
    if (links && typeof links === 'object') {
      const entries = Object.entries(links);
      if (entries.length > 0) {
        const value = entries[0]?.[1];
        if (typeof value === 'string') {
          // strip the optional .link_aux suffix — link_target is the part before the first dot
          // (only if an aux was appended; otherwise return as-is)
          return value;
        }
      }
    }
  } catch {
    // ignore malformed data
  }
  return null;
}

// ─── Resolvers ────────────────────────────────────────────────────────────────

export const messengerResolvers: Resolvers = {
  Query: {
    /**
     * messengerUser(userId) — look up a single messenger user by their user_id.
     * Falls back to the acting user (from bearer token) when userId is not provided.
     */
    messengerUser: async (_root, args, ctx: AppContext) => {
      const actingUserId = await resolveActingUserId(ctx);
      if (!actingUserId) return null;
      const userId = args.userId ?? actingUserId;
      if (!userId) return null;
      if (!(await visibleMessengerUserIds(ctx, actingUserId, [userId])).has(userId)) return null;
      return (await getUsers(ctx.db, [userId], actingUserId))[0] ?? null;
    },

    /**
     * messengerUsers(userIds) — bulk user lookup with presence resolved in one
     * round trip (backs the SendBird-compat user-list query and the Study
     * presence roster on the frontend).
     */
    messengerUsers: async (_root, args, ctx: AppContext) => {
      const actingUserId = await resolveActingUserId(ctx);
      if (!actingUserId) return [];
      const userIds = (args.userIds ?? []).filter((id): id is string => typeof id === 'string' && id.length > 0);
      if (!userIds.length) return [];
      const visible = await visibleMessengerUserIds(ctx, actingUserId, userIds);
      return getUsers(ctx.db, userIds.filter((id) => visible.has(id)), actingUserId);
    },

    /**
     * messengerMyChannels(userId, customTypes) — all joined channels for a user,
     * with unread_message_count, last_message, and members pre-assembled by the
     * service. customTypes narrows by channel custom_type (e.g. the study-group
     * list excludes 'DM' channels — DMs are not study groups).
     */
    messengerMyChannels: async (_root, args, ctx: AppContext) => {
      const userId = await requireSelf(ctx, args.userId);
      if (!userId) return [];
      const customTypes = (args.customTypes ?? []).filter((t): t is string => typeof t === 'string' && t.length > 0);
      return getMyChannels(ctx.db, userId, customTypes.length ? { customTypes } : {});
    },

    /**
     * messengerChannel(channelUrl) — single channel.
     * Viewer user_id (from bearer) is passed so unread_message_count is accurate.
     */
    messengerChannel: async (_root, args, ctx: AppContext) => {
      if (!args.channelUrl) return null;
      const viewerUserId = await resolveActingUserId(ctx);
      const access = await getChannelAccess(ctx.db, args.channelUrl, viewerUserId);
      if (!access.canRead) return null;
      const channel = await getChannel(ctx.db, args.channelUrl, viewerUserId ?? undefined);
      return channel ? projectChannelForViewer(channel, access) : null;
    },

    /**
     * messengerChannelOperators(channelUrl) — members with role === 'operator',
     * returned as MessengerUser objects (only user_id is selected by the controller).
     */
    messengerChannelOperators: async (_root, args, ctx: AppContext) => {
      if (!args.channelUrl) return [];
      const viewerUserId = await resolveActingUserId(ctx);
      const access = await getChannelAccess(ctx.db, args.channelUrl, viewerUserId);
      if (!access.joined) return [];
      const members = await getChannelMembers(ctx.db, args.channelUrl);
      return members.filter((m) => m.role === 'operator' && m.state === 'joined');
    },

    /**
     * messengerChannelBannedMembers(channelUrl) — the channel's banned rows,
     * for the admin "Banned" section ONLY. Banned rows are excluded from every
     * normal member list/count (getChannelMembers default); this is the single
     * opt-in surface, gated on the caller being an operator.
     */
    messengerChannelBannedMembers: async (_root, args, ctx: AppContext) => {
      if (!args.channelUrl) return [];
      if (!(await requireOperator(ctx, args.channelUrl))) return [];
      const members = await getChannelMembers(ctx.db, args.channelUrl, { includeBanned: true });
      return members.filter((m) => m.state === 'banned');
    },

    /**
     * messengerMessages(channelUrl, limit, before) — paginated channel history.
     * `before` is a nanoid string cursor (message_id of the oldest visible message).
     * getMessages() already supports cursor-based pagination by before.
     */
    messengerMessages: async (_root, args, ctx: AppContext) => {
      if (!args.channelUrl) return [];
      const actingUserId = await resolveActingUserId(ctx);
      const access = await getChannelAccess(ctx.db, args.channelUrl, actingUserId);
      if (!access.canRead) return [];
      if (access.customType !== 'DM') countChat('history_page');
      const customTypes = (args.customTypes ?? []).filter(
        (t): t is string => typeof t === 'string' && t.length > 0,
      );
      return getMessages(ctx.db, args.channelUrl, {
        limit: args.limit ?? 30,
        before: args.before ?? undefined,
        ...(customTypes.length ? { customTypes } : {}),
      });
    },

    /**
     * messengerMessage(messageId) — single message by ID.
     * getMessage() requires (db, channelUrl, messageId); since we only have messageId,
     * we do a minimal inline Kysely query to resolve the channel_url first, then call
     * getMessage() — this avoids adding a new function to messages.ts.
     */
    messengerMessage: async (_root, args, ctx: AppContext) => {
      if (!args.messageId) return null;
      // Resolve channel_url from the message_id so we can call the existing getMessage().
      const row = await ctx.db
        .selectFrom('messenger_messages')
        .select(['channel_url'])
        .where('message_id', '=', args.messageId)
        .where((eb) => eb.or([eb('is_deleted', 'is', null), eb('is_deleted', '=', 0)]))
        .executeTakeFirst();
      if (!row) return null;
      const actingUserId = await resolveActingUserId(ctx);
      if (!(await getChannelAccess(ctx.db, row.channel_url, actingUserId)).canRead) return null;
      return getMessage(ctx.db, row.channel_url, args.messageId);
    },

    /**
     * messengerThreadMessages(parentMessageId) — replies to a parent message.
     */
    messengerThreadMessages: async (_root, args, ctx: AppContext) => {
      if (!args.parentMessageId) return [];
      const parent = await ctx.db.selectFrom('messenger_messages').select('channel_url')
        .where('message_id', '=', args.parentMessageId)
        .where((eb) => eb.or([eb('is_deleted', 'is', null), eb('is_deleted', '=', 0)]))
        .executeTakeFirst();
      if (!parent) return [];
      const actingUserId = await resolveActingUserId(ctx);
      if (!(await getChannelAccess(ctx.db, parent.channel_url, actingUserId)).canRead) return [];
      countChat('thread_read');
      return getThread(ctx.db, args.parentMessageId);
    },

    /**
     * messengerUnreadDMs(userId) — DM channels with unread messages.
     * Returns [{channel_url, other_user_id, unread_count}].
     * other_user_id is the channel member whose user_id !== the requesting user.
     */
    messengerUnreadDMs: async (_root, args, ctx: AppContext) => {
      const userId = await requireSelf(ctx, args.userId);
      if (!userId) return [];

      const dmChannels = await getMyDMs(ctx.db, userId);

      return dmChannels
        .filter((ch) => ch.unread_message_count > 0)
        .map((ch) => {
          const otherMember = ch.members.find((m) => m.user_id !== userId);
          return {
            channel_url: ch.channel_url,
            other_user_id: otherMember?.user_id ?? null,
            unread_count: ch.unread_message_count,
          };
        });
    },

    /**
     * pagecomments(channelUrl, pageSlug) — page-scoped study comments plus
     * per-verse com/img counts resolved server-side (spec P1): one round trip
     * where the client previously needed messages + commentaryLocations/
     * imageLocations.
     */
    pagecomments: async (_root, args, ctx: AppContext) => {
      if (!args.channelUrl || !args.pageSlug) return null;
      const actingUserId = await resolveActingUserId(ctx);
      if (!(await getChannelAccess(ctx.db, args.channelUrl, actingUserId)).canRead) return null;
      return getPageComments(ctx.db, args.channelUrl, args.pageSlug);
    },

    /**
     * notifications — the acting user's derived notification feed (replies to /
     * reactions on their messages, plus pending group invites). Auth-only: an
     * unauthenticated caller gets an empty list. See notifications.ts.
     */
    notifications: async (_root, args: { all?: boolean | null }, ctx: AppContext) => {
      const userId = await resolveActingUserId(ctx);
      if (!userId) return [];
      return getNotifications(ctx.db, userId, { all: !!args.all });
    },

    /** notificationOverflow — items the per-type caps hide (drives "+X more"). */
    notificationOverflow: async (_root, _args, ctx: AppContext) => {
      const userId = await resolveActingUserId(ctx);
      if (!userId) return 0;
      return getNotificationOverflow(ctx.db, userId);
    },

    /**
     * notificationUnreadCount — unread count for the bell badge.
     */
    notificationUnreadCount: async (_root, _args, ctx: AppContext) => {
      const userId = await resolveActingUserId(ctx);
      if (!userId) return 0;
      return getUnreadNotificationCount(ctx.db, userId);
    },
  },

  // ─── MessengerMessage field resolvers ──────────────────────────────────────

  MessengerMessage: {
    /**
     * link_type — extracted from the `data` JSON string (not a top-level DTO field).
     * The MessageDTO packs links as: { links: { [link_type]: link_target } }
     */
    link_type: (parent) => extractLinkType(parent as unknown as MessageDTO),

    /**
     * link_target — extracted from the `data` JSON string.
     */
    link_target: (parent) => extractLinkTarget(parent as unknown as MessageDTO),

    /**
     * reactions — the DTO stores reactions as [{key, user_ids}] but the SDL expects
     * [{reaction_key, user_ids}]. Rename key → reaction_key here.
     */
    reactions: (parent) => {
      const msg = parent as unknown as MessageDTO;
      if (!msg.reactions) return [];
      return msg.reactions.map((r) => ({
        reaction_key: r.key,
        user_ids: r.user_ids,
      }));
    },

    /**
     * user_id — the DTO has this on the top level; expose it directly.
     * (MessageDTO.user_id is not on the DTO — it's accessible as user.user_id.
     *  The DB row has user_id; expose from the DTO's user object as fallback.)
     */
    user_id: (parent) => {
      const msg = parent as unknown as MessageDTO & { user_id?: string };
      // MessageDTO doesn't have a top-level user_id, but the DB row does.
      // The SDL field user_id should come from the message row itself.
      // assembleMessageDTO doesn't copy user_id to the DTO — use user.user_id.
      return msg.user_id ?? msg.user?.user_id ?? null;
    },
  },

  // ─── MessengerThreadInfo field resolvers ───────────────────────────────────

  MessengerThreadInfo: {
    /**
     * most_replied_users — the DTO names this `most_replies` (legacy service
     * shape); the SDL/client contract is `most_replied_users` (what
     * shapeThreadInfo on the frontend reads). Rename here, like reactions'
     * key → reaction_key above.
     */
    most_replied_users: (parent) => {
      const ti = parent as unknown as NonNullable<MessageDTO['thread_info']>;
      return ti.most_replies ?? [];
    },
  },

  // ─── Mutations ────────────────────────────────────────────────────────────────

  Mutation: {
    /**
     * messengerCreateChannel — create a new channel with the acting user as operator.
     * operatorIds: explicit list of user_ids to flag as operators (in addition to
     * the acting user when available). userIds is seeded from operatorIds so all
     * operators are added as members on creation.
     * Returns the full ChannelDTO (null on failure — reader DB suppressed via catch).
     */
    messengerCreateChannel: async (_root, args, ctx: AppContext) => {
      const { name, customType, description, coverUrl, operatorIds, userIds: argUserIds, channelUrl: argChannelUrl, isDistinct } = args as {
        name?: string | null;
        customType?: string | null;
        description?: string | null;
        coverUrl?: string | null;
        operatorIds?: string[] | null;
        userIds?: string[] | null;
        channelUrl?: string | null;
        isDistinct?: boolean | null;
      };
      if (!name) return null;
      const actingUserId = await resolveActingUserId(ctx);
      if (!actingUserId) return null; // authentication required — no anonymous channel creation

      try {
        const operators: string[] = operatorIds?.filter(Boolean) as string[] ?? [];
        // Ensure acting user is included as operator when present
        if (actingUserId && !operators.includes(actingUserId)) {
          operators.push(actingUserId);
        }

        // Merge explicit userIds with operators — union of both, deduped
        const extraUsers: string[] = argUserIds?.filter(Boolean) as string[] ?? [];
        const allUserIds = [...new Set([...operators, ...extraUsers])];

        const validTypes = ['private', 'public', 'open', 'solo', 'DM'] as const;
        const resolvedType = (validTypes.includes(customType as typeof validTypes[number])
          ? customType
          : 'private') as 'private' | 'public' | 'open' | 'solo' | 'DM';

        if (resolvedType === 'solo' && allUserIds.length !== 1) return null;

        const creating = createChannel(ctx.db, {
          name,
          customType: resolvedType,
          description: description ?? undefined,
          coverUrl: coverUrl ?? undefined,
          userIds: allUserIds,
          operatorIds: operators,
          isDistinct: !!isDistinct,
          // A distinct channel (1:1 DM) must dedupe by member set — ignore any
          // client-forced channelUrl so the existing conversation is reused.
          ...(argChannelUrl && !isDistinct ? { channelUrl: argChannelUrl } : {}),
        });

        // Room sync: every member's live sockets must hear this channel NOW —
        // without this a freshly created DM is silent for the recipient (and
        // the creator's own new group is deaf) until they reconnect.
        await Promise.all(allUserIds.map(id => withAdmission(id, async excluded => {
          const channel = await creating;
          if (!excluded.has(channel.channel_url)) getBus().joinRoom(id, channel.channel_url);
        })));

        if (resolvedType !== 'DM') countChat('group_created');
        return creating;
      } catch {
        countChat('group_error');
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return null as any;
      }
    },

    /**
     * messengerUpdateChannel — update name, description, and/or the
     * membersCanInvite metadata flag of an existing channel.
     * Uses inline Kysely (no dedicated service export for partial updates);
     * membersCanInvite merges into the metadata JSON via updateChannelMetadataKey.
     * Returns the updated ChannelDTO (null on failure).
     */
    messengerUpdateChannel: async (_root, args, ctx: AppContext) => {
      const { channelUrl, name, description, membersCanInvite } = args as {
        channelUrl?: string | null;
        name?: string | null;
        description?: string | null;
        membersCanInvite?: boolean | null;
      };
      if (!channelUrl) return null;
      // Operator-only: don't let any authenticated user rename a channel.
      if (!(await requireOperator(ctx, channelUrl))) return null;

      try {
        // Build the update set only from supplied fields
        const updates: Record<string, string> = {};
        if (name != null) updates['name'] = name;
        if (description != null) updates['description'] = description;

        if (Object.keys(updates).length > 0) {
          await ctx.db
            .updateTable('messenger_channels')
            .set(updates as { name?: string; description?: string })
            .where('channel_url', '=', channelUrl)
            .execute();
        }

        if (membersCanInvite != null) {
          await updateChannelMetadataKey(ctx.db, channelUrl, 'membersCanInvite', !!membersCanInvite);
        }

        return await getChannel(ctx.db, channelUrl);
      } catch (err) {
        console.error('messengerUpdateChannel error:', err);
        return null;
      }
    },

    /**
     * messengerUpdateUser — update nickname and/or profileUrl for a messenger user.
     * Calls updateUserNickname + updateUserProfileUrl then re-fetches via getUser.
     * Returns the updated UserDTO (null on failure).
     */
    messengerUpdateUser: async (_root, args, ctx: AppContext) => {
      const { userId, nickname, profileUrl } = args as {
        userId?: string | null;
        nickname?: string | null;
        profileUrl?: string | null;
      };
      const targetUserId = await requireSelf(ctx, userId);
      if (!targetUserId) return null;

      try {
        if (nickname != null) {
          await updateUserNickname(ctx.db, targetUserId, nickname);
        }
        if (profileUrl != null) {
          await updateUserProfileUrl(ctx.db, targetUserId, profileUrl);
        }
        return (await getUsers(ctx.db, [targetUserId], targetUserId))[0] ?? null;
      } catch (err) {
        console.error('messengerUpdateUser error:', err);
        return null;
      }
    },

    /**
     * messengerUpdateUserMetadata — replace a user's metadata JSON.
     * metadata arrives as a JSON string from the SDL (String scalar) — parse it here.
     * Returns true on success, false on parse error or DB failure (reader suppressed).
     */
    messengerUpdateUserMetadata: async (_root, args, ctx: AppContext) => {
      const { userId, metadata } = args as {
        userId?: string | null;
        metadata?: string | null;
      };
      const targetUserId = await requireSelf(ctx, userId);
      if (!targetUserId || metadata == null) return false;

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(metadata) as Record<string, unknown>;
      } catch {
        console.error('messengerUpdateUserMetadata: invalid JSON in metadata arg');
        return false;
      }

      try {
        if (!isProfileUpdate(parsed)) return false;
        if (!(await canShareActivity(ctx.db, targetUserId, parsed.activeGroup))) return false;
        return await updateUserMetadata(ctx.db, targetUserId, parsed);
      } catch (err) {
        console.error('messengerUpdateUserMetadata error:', err);
        return false;
      }
    },

    /**
     * messengerUpdateMemberRole — change a member's role in a channel.
     * role is 'operator' | 'member'. Inline Kysely update on messenger_members,
     * scoped to state='joined' — defense in depth (spec §2): a banned (or
     * merely invited/requested) target must not be promotable; requireOperator
     * checks role without state, so a banned row holding role='operator' would
     * pass every operator gate.
     * Emits membership_changed on the RealtimeBus.
     * Returns true on success, false on failure.
     */
    messengerUpdateMemberRole: async (_root, args, ctx: AppContext) => {
      const { channelUrl, userId, role } = args as {
        channelUrl?: string | null;
        userId?: string | null;
        role?: string | null;
      };
      if (!channelUrl || !userId || !role) return false;

      const validRoles = ['operator', 'member'] as const;
      if (!validRoles.includes(role as typeof validRoles[number])) return false;
      // Operator-only: only an operator may promote/demote members.
      if (!(await requireOperator(ctx, channelUrl))) return false;
      if (userId === await channelOwner(ctx, channelUrl) && role !== 'operator') return false;

      try {
        const result = await ctx.db
          .updateTable('messenger_members')
          .set({ role: role as 'operator' | 'member' })
          .where('channel_url', '=', channelUrl)
          .where('user_id', '=', userId)
          .where('state', '=', 'joined')
          .executeTakeFirst();

        const updated = Number(result.numUpdatedRows) > 0;
        if (updated) {
          getBus().emit('membership_changed', channelRoom(channelUrl), { channelUrl, userId, role });
        }
        return updated;
      } catch (err) {
        console.error('messengerUpdateMemberRole error:', err);
        return false;
      }
    },

    /**
     * messengerSetMute — operator mutes/unmutes a member. A muted member's
     * send_message is rejected by the realtime handler. Emits membership_changed.
     */
    messengerSetMute: async (_root, args, ctx: AppContext) => {
      const { channelUrl, userId, muted } = args as {
        channelUrl?: string | null;
        userId?: string | null;
        muted?: boolean | null;
      };
      if (!channelUrl || !userId) return false;
      if (!(await requireOperator(ctx, channelUrl))) return false;
      if (userId === await channelOwner(ctx, channelUrl)) return false;

      try {
        const ok = await setMemberMuted(ctx.db, channelUrl, userId, !!muted);
        if (ok) {
          getBus().emit('membership_changed', channelRoom(channelUrl), { channelUrl, userId, muted: !!muted });
        }
        return ok;
      } catch (err) {
        console.error('messengerSetMute error:', err);
        return false;
      }
    },

    /**
     * messengerRemoveMember — remove a user from a channel entirely.
     * Two paths with different delete scopes (ban-escape guard, spec §2):
     *   - SELF-removal ("leave"): removeUserFromChannelUnlessBanned — a banned
     *     user leaving must not delete their own ban row and rejoin.
     *   - operator-initiated removal (kick): removeUserFromChannel — full
     *     delete regardless of state; the operator kick (and unban) are the
     *     only ways a banned row dies.
     * Emits membership_changed on the RealtimeBus.
     * Returns true if a row was deleted, false otherwise.
     */
    messengerRemoveMember: async (_root, args, ctx: AppContext) => {
      const { channelUrl, userId } = args as {
        channelUrl?: string | null;
        userId?: string | null;
      };
      if (!channelUrl || !userId) return false;
      // Allow an operator to remove anyone, OR a user to remove themselves (leave).
      const actingUserId = await resolveActingUserId(ctx);
      if (!actingUserId) return false;
      const isSelf = actingUserId === userId;
      if (!isSelf && !(await requireOperator(ctx, channelUrl))) return false;
      if (userId === await channelOwner(ctx, channelUrl)) return false;

      try {
        const removed = isSelf
          ? await removeUserFromChannelUnlessBanned(ctx.db, channelUrl, userId)
          : await removeUserFromChannel(ctx.db, channelUrl, userId);
        if (removed) {
          // Emit both: membership_changed (channel refresh) + user_left (symmetry with
          // user_joined; the client listens for both). Emit BEFORE leaveRoom so the
          // removed user's own sockets still receive the event (their live kick).
          getBus().emit('membership_changed', channelRoom(channelUrl), { channelUrl, userId });
          getBus().emit('user_left', channelRoom(channelUrl), { channelUrl, user: userId });
          getBus().leaveRoom(userId, channelUrl);
        }
        return removed;
      } catch (err) {
        console.error('messengerRemoveMember error:', err);
        return false;
      }
    },

    /**
     * messengerBanMember — operator bans a user (spec §2). Upserts the
     * membership row to state='banned' + role='member' (banUserFromChannel);
     * the banned user disappears from all rosters/counts and every re-entry
     * path (join, invite-link, acceptInvitation, open/public joins) refuses.
     * Emits membership_changed + user_left (the user is gone from the roster,
     * symmetric with messengerRemoveMember).
     */
    messengerBanMember: async (_root, args, ctx: AppContext) => {
      const { channelUrl, userId } = args as {
        channelUrl?: string | null;
        userId?: string | null;
      };
      if (!channelUrl || !userId) return false;
      if (!(await requireOperator(ctx, channelUrl))) return false;
      if (userId === await channelOwner(ctx, channelUrl)) return false;

      try {
        const banned = await banUserFromChannel(ctx.db, channelUrl, userId);
        if (banned) {
          getBus().emit('membership_changed', channelRoom(channelUrl), { channelUrl, userId, state: 'banned' });
          getBus().emit('user_left', channelRoom(channelUrl), { channelUrl, user: userId });
          // Emits first (so the banned user's sockets get their live kick),
          // then evict them from the room — a banned user must not keep
          // receiving the channel's live traffic for the rest of their session.
          getBus().leaveRoom(userId, channelUrl);
        }
        return banned;
      } catch (err) {
        console.error('messengerBanMember error:', err);
        return false;
      }
    },

    /**
     * messengerUnbanMember — operator lifts a ban (spec §2). Deletes the
     * membership row only when state='banned'; the user may then rejoin.
     * Emits membership_changed on success.
     */
    messengerUnbanMember: async (_root, args, ctx: AppContext) => {
      const { channelUrl, userId } = args as {
        channelUrl?: string | null;
        userId?: string | null;
      };
      if (!channelUrl || !userId) return false;
      if (!(await requireOperator(ctx, channelUrl))) return false;

      try {
        const unbanned = await unbanUserFromChannel(ctx.db, channelUrl, userId);
        if (unbanned) {
          getBus().emit('membership_changed', channelRoom(channelUrl), { channelUrl, userId });
        }
        return unbanned;
      } catch (err) {
        console.error('messengerUnbanMember error:', err);
        return false;
      }
    },

    /**
     * messengerInviteMembers — insert membership rows with state='invited' for each userId.
     * Authorization (spec §1): operators may always invite; joined members only when
     * channel metadata membersCanInvite === true; everyone else is rejected.
     * addUserToChannel() always sets state='joined', so we insert inline with state='invited'.
     * Duplicate-key (already a member) is silently skipped per invitation semantics.
     * Emits membership_changed once per invited user.
     * Returns true if at least one invitation was recorded, false on complete failure.
     */
    messengerInviteMembers: async (_root, args, ctx: AppContext) => {
      const { channelUrl, userIds } = args as {
        channelUrl?: string | null;
        userIds?: string[] | null;
      };
      if (!channelUrl || !userIds?.length) return false;

      const actingUserId = await resolveActingUserId(ctx);
      if (!actingUserId) return false;
      if (!(await canUserInvite(ctx.db, channelUrl, actingUserId))) return false;
      const inviteAccess = await getChannelAccess(ctx.db, channelUrl, actingUserId);
      if (!inviteAccess.enabled || inviteAccess.customType === 'solo') return false;
      if (inviteAccess.explicit && inviteAccess.membershipPolicy === 'fixed' && !inviteAccess.operator) return false;

      let anySuccess = false;
      for (const userId of userIds) {
        if (!userId) continue;
        try {
          await ctx.db
            .insertInto('messenger_members')
            .values({
              channel_url: channelUrl,
              user_id: userId,
              role: 'member',
              state: 'invited',
            })
            .execute();
          anySuccess = true;
          getBus().emit('membership_changed', channelRoom(channelUrl), { channelUrl, userId, state: 'invited' });
          void pushNotificationToUser(ctx.db, {
            userId, type: 'invite', actorId: actingUserId,
            dedupeKey: `invite:${channelUrl}`,
            channelUrl, messageId: null, text: 'You received a study-group invitation',
          });
        } catch (err) {
          // Duplicate-key (already a member/invited) is fine; a real failure must NOT
          // be masked as success.
          if (!isDuplicateKeyError(err)) {
            console.error('messengerInviteMembers insert error:', err);
            return false;
          }
          if (inviteAccess.customType === 'private') {
            const pending = await ctx.db.selectFrom('messenger_members')
              .select('user_id')
              .where('channel_url', '=', channelUrl)
              .where('user_id', '=', userId)
              .where('state', '=', 'invited')
              .executeTakeFirst();
            if (pending) anySuccess = true;
          }
        }
      }
      return anySuccess;
    },

    /**
     * messengerAcceptInvitation — transition a member's state from 'invited' → 'joined'.
     * Delegates to acceptChannelInvitation, whose WHERE state='invited' clause
     * explicitly refuses 'banned' rows (re-entry guard, spec §2 — this is an
     * UPDATE path, so the duplicate-key skip on the insert paths doesn't apply).
     * Falls back to acting user when userId arg matches the bearer.
     * Emits user_joined + membership_changed on accept.
     * Returns true on success, false on failure.
     */
    messengerAcceptInvitation: async (_root, args, ctx: AppContext) => {
      const { channelUrl, userId } = args as {
        channelUrl?: string | null;
        userId?: string | null;
      };
      const targetUserId = await requireSelf(ctx, userId);
      if (!channelUrl || !targetUserId) return false;

      try {
        const access = await getChannelAccess(ctx.db, channelUrl, targetUserId);
        if (!access.enabled || access.customType === 'solo') return false;
        const accepted = await acceptChannelInvitation(ctx.db, channelUrl, targetUserId);
        if (accepted) {
          countChat('invite_accepted');
          // Room sync BEFORE the emits so the accepter's own sockets are in the
          // room and receive their first membership events live.
          getBus().joinRoom(targetUserId, channelUrl);
          getBus().emit('user_joined', channelRoom(channelUrl), { channelUrl, userId: targetUserId });
          getBus().emit('membership_changed', channelRoom(channelUrl), { channelUrl, userId: targetUserId, state: 'joined' });
        }
        return accepted;
      } catch {
        countChat('group_error');
        return false;
      }
    },

    /**
     * messengerDeclineInvitation — remove the invited membership row.
     * Deletes WHERE state='invited' ONLY (deleteMembershipRowInState): a
     * banned row must survive (ban-escape guard, spec §2), and since the
     * userId arg lets a caller target an arbitrary user, the state scope is
     * also what stops decline from doubling as a member-removal backdoor for
     * joined rows.
     * Emits membership_changed on the RealtimeBus.
     * Returns true if an invited row was removed, false otherwise.
     */
    messengerDeclineInvitation: async (_root, args, ctx: AppContext) => {
      const { channelUrl, userId } = args as {
        channelUrl?: string | null;
        userId?: string | null;
      };
      const targetUserId = await requireSelf(ctx, userId);
      if (!channelUrl || !targetUserId) return false;

      try {
        const removed = await deleteMembershipRowInState(ctx.db, channelUrl, targetUserId, 'invited');
        if (removed) {
          getBus().emit('membership_changed', channelRoom(channelUrl), { channelUrl, userId: targetUserId });
        }
        return removed;
      } catch (err) {
        console.error('messengerDeclineInvitation error:', err);
        return false;
      }
    },

    /**
     * markNotificationRead — mark a single derived notification read for the
     * acting user (persisted in messenger_users.metadata). Auth-only.
     */
    markNotificationRead: async (_root, args, ctx: AppContext) => {
      const { notificationId } = args as { notificationId?: string | null };
      const userId = await resolveActingUserId(ctx);
      if (!userId || !notificationId) return false;
      try {
        return await markNotificationRead(ctx.db, userId, notificationId);
      } catch (err) {
        console.error('markNotificationRead error:', err);
        return false;
      }
    },

    /**
     * markAllNotificationsRead — advance the acting user's read watermark to NOW().
     */
    markAllNotificationsRead: async (_root, _args, ctx: AppContext) => {
      const userId = await resolveActingUserId(ctx);
      if (!userId) return false;
      try {
        return await markAllNotificationsRead(ctx.db, userId);
      } catch (err) {
        console.error('markAllNotificationsRead error:', err);
        return false;
      }
    },

    /** Operator-only configuration API. Persona/profile/model data remains in DB. */
    messengerConfigureStudyGroup: async (_root, args, ctx: AppContext) => {
      const { channelUrl, policy, discussion } = args as {
        channelUrl: string;
        policy: Record<string, unknown>;
        discussion?: Record<string, unknown> | null;
      };
      const actor = await requireOperator(ctx, channelUrl);
      if (!actor || !policy || typeof policy !== 'object') return false;
      const oneOf = <T extends string>(value: unknown, values: readonly T[]): T | null =>
        typeof value === 'string' && values.includes(value as T) ? value as T : null;
      const visibility = oneOf(policy['visibility'], ['private', 'public', 'unlisted'] as const);
      const membership = oneOf(policy['membershipPolicy'], ['open', 'request', 'fixed'] as const);
      const root = oneOf(policy['rootPostPolicy'], ['members', 'authenticated', 'nobody'] as const);
      const reply = oneOf(policy['replyPolicy'], ['members', 'authenticated', 'nobody'] as const);
      const reaction = oneOf(policy['reactionPolicy'], ['members', 'authenticated', 'nobody'] as const);
      const ownerUserId = typeof policy['ownerUserId'] === 'string' ? policy['ownerUserId'] : actor;
      if (!visibility || !membership || !root || !reply || !reaction) return false;
      const existingOwner = await channelOwner(ctx, channelUrl);
      if (existingOwner && ownerUserId !== existingOwner && actor !== existingOwner) return false;
      const ownerMembership = await getMembership(ctx.db, channelUrl, ownerUserId);
      if (ownerMembership?.state !== 'joined' || ownerMembership.role !== 'operator') return false;

      try {
        await ctx.db.transaction().execute(async (trx) => {
          await trx.insertInto('messenger_channel_policy').values({
            channel_url: channelUrl,
            owner_user_id: ownerUserId,
            visibility,
            membership_policy: membership,
            root_post_policy: root,
            reply_policy: reply,
            reaction_policy: reaction,
            outsider_comments_live: policy['outsiderCommentsLive'] === true ? 1 : 0,
            listed: policy['listed'] === true ? 1 : 0,
            enabled: policy['enabled'] === true ? 1 : 0,
          }).onDuplicateKeyUpdate({
            owner_user_id: ownerUserId,
            visibility,
            membership_policy: membership,
            root_post_policy: root,
            reply_policy: reply,
            reaction_policy: reaction,
            outsider_comments_live: policy['outsiderCommentsLive'] === true ? 1 : 0,
            listed: policy['listed'] === true ? 1 : 0,
            enabled: policy['enabled'] === true ? 1 : 0,
          }).execute();

          if (discussion) {
            const number = (key: string, fallback: number) => {
              const value = discussion[key];
              return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
            };
            const promptTemplate = String(discussion['promptTemplate'] ?? '').trim();
            const responseGuardrails = String(discussion['responseGuardrails'] ?? '').trim();
            if (!promptTemplate || !responseGuardrails) throw new Error('discussion prompts are required');
            const values = {
              channel_url: channelUrl,
              enabled: discussion['enabled'] === true ? 1 : 0,
              timezone: String(discussion['timezone'] ?? 'America/Denver'),
              local_start_time: String(discussion['localStartTime'] ?? '08:00:00'),
              discursive_weight: number('discursiveWeight', 80),
              narrative_weight: number('narrativeWeight', 20),
              min_bot_voices: number('minBotVoices', 3),
              max_bot_voices: number('maxBotVoices', 5),
              max_bot_messages: number('maxBotMessages', 12),
              bot_window_hours: number('botWindowHours', 72),
              min_delay_minutes: number('minDelayMinutes', 45),
              max_delay_minutes: number('maxDelayMinutes', 240),
              prompt_template: promptTemplate,
              response_guardrails: responseGuardrails,
            };
            if (values.discursive_weight + values.narrative_weight !== 100) throw new Error('topic weights must total 100');
            await trx.insertInto('bom_ai_discussion_config').values(values)
              .onDuplicateKeyUpdate(values).execute();
          }
        });
        return true;
      } catch (error) {
        console.error('messengerConfigureStudyGroup error:', error);
        return false;
      }
    },

    messengerSetThreadLocked: async (_root, args, ctx: AppContext) => {
      const root = await ctx.db.selectFrom('messenger_messages').select('channel_url')
        .where('message_id', '=', args.rootMessageId).where('parent_message_id', 'is', null)
        .executeTakeFirst();
      if (!root || !(await requireOperator(ctx, root.channel_url))) return false;
      const locked = args.locked === true;
      await ctx.db.insertInto('messenger_thread_state').values({
        root_message_id: args.rootMessageId,
        channel_url: root.channel_url,
        status: locked ? 'locked' : 'active',
        locked_at: locked ? new Date() : null,
        lock_reason: locked ? args.reason ?? 'operator' : null,
      }).onDuplicateKeyUpdate({
        status: locked ? 'locked' : 'active',
        locked_at: locked ? new Date() : null,
        lock_reason: locked ? args.reason ?? 'operator' : null,
      }).execute();
      return true;
    },

    messengerReportMessage: async (_root, args, ctx: AppContext) => {
      const actor = await resolveActingUserId(ctx);
      if (!actor || !args.reason?.trim()) return false;
      const message = await ctx.db.selectFrom('messenger_messages').select('channel_url')
        .where('message_id', '=', args.messageId).executeTakeFirst();
      if (!message || !(await getChannelAccess(ctx.db, message.channel_url, actor)).canRead) return false;
      try {
        await ctx.db.insertInto('messenger_content_report').values({
          message_id: args.messageId,
          reporter_user_id: actor,
          reason: args.reason.trim().slice(0, 64),
          detail: args.detail?.trim().slice(0, 1000) || null,
        }).execute();
        return true;
      } catch (error) {
        return isDuplicateKeyError(error);
      }
    },
  },
};
