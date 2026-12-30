/**
 * Study alert preferences (docs/specs/2026-11-30-studying-notifications.md §5.4-5.5).
 * Auth required; acts on the caller only. Merges only the `studyAlerts` metadata key,
 * so the server stays the source of truth (never via messengerUpdateUserMetadata).
 */
import type { Kysely } from 'kysely';
import type { DB } from '../../../codegen/db.js';
import type { Resolvers } from '../../../codegen/graphql.js';
import type { AppContext } from '../context.js';
import { md5 } from '../../auth/identity.js';
import { modifyUserMetadata } from '../../messaging/users.js';
import {
  eligibleGroupTypes,
  forgetStudyMemo,
  readStudyPrefs,
  type StudyAlertPrefs,
} from '../../notifications/study.js';

function requireUser(ctx: AppContext): string {
  if (!ctx.auth) throw new Error('Authentication required');
  return md5(ctx.auth.userId);
}

async function eligibleGroups(db: Kysely<DB>, userId: string, muted: string[]) {
  const types = eligibleGroupTypes() as Array<'private' | 'public'>;
  if (!types.length) return [];
  const rows = await db
    .selectFrom('messenger_members')
    .innerJoin('messenger_channels', 'messenger_channels.channel_url', 'messenger_members.channel_url')
    .select(['messenger_channels.channel_url as channel_url', 'messenger_channels.name as name'])
    .where('messenger_members.user_id', '=', userId)
    .where('messenger_members.state', '=', 'joined')
    .where('messenger_channels.custom_type', 'in', types)
    .orderBy('messenger_channels.name')
    .execute();
  const mutedSet = new Set(muted);
  return rows.map((r) => ({ channelUrl: r.channel_url, name: r.name, muted: mutedSet.has(r.channel_url) }));
}

async function loadPrefs(db: Kysely<DB>, userId: string): Promise<{ exists: boolean; prefs: StudyAlertPrefs }> {
  const row = await db.selectFrom('messenger_users').select('metadata').where('user_id', '=', userId).executeTakeFirst();
  return { exists: !!row, prefs: readStudyPrefs(row?.metadata) };
}

export const studyAlertsResolvers: Resolvers = {
  Query: {
    studyAlertPreferences: async (_root, _args, ctx: AppContext) => {
      const userId = requireUser(ctx);
      const { prefs } = await loadPrefs(ctx.db, userId);
      return { ...prefs, groups: await eligibleGroups(ctx.db, userId, prefs.mutedGroups) };
    },
  },
  Mutation: {
    setStudyAlertPreferences: async (_root, args, ctx: AppContext) => {
      const userId = requireUser(ctx);
      if (args.channelUrl) {
        const member = await ctx.db
          .selectFrom('messenger_members')
          .select('state')
          .where('channel_url', '=', args.channelUrl)
          .where('user_id', '=', userId)
          .executeTakeFirst();
        if (member?.state !== 'joined') throw new Error('Not a member of this group');
      }
      let next!: StudyAlertPrefs;
      let optedIn = false;
      const saved = await modifyUserMetadata(ctx.db, userId, metadata => {
        const prefs = readStudyPrefs(metadata);
        next = { ...prefs };
        if (typeof args.share === 'boolean') next.share = args.share;
        if (typeof args.receive === 'boolean') next.receive = args.receive;
        if (typeof args.prompted === 'boolean') next.prompted = args.prompted;
        if (args.channelUrl) {
          const set = new Set(next.mutedGroups);
          if (args.muted ?? true) set.add(args.channelUrl); else set.delete(args.channelUrl);
          next.mutedGroups = [...set];
        }
        optedIn = next.share && !prefs.share;
        return { studyAlerts: next };
      });
      if (!saved) throw new Error('No messenger profile for this account yet');
      if (optedIn) forgetStudyMemo(userId);
      return { ...next, groups: await eligibleGroups(ctx.db, userId, next.mutedGroups) };
    },
  },
};
