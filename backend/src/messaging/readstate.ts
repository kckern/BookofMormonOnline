import { type Kysely, sql } from 'kysely';
import type { DB } from '../../codegen/db.js';

const afterCursor = sql<boolean>`(
  msg.created_at > m.last_read_at OR
  (msg.created_at = m.last_read_at AND
   LPAD(msg.message_id, 11, '0') > LPAD(m.last_read_message_id, 11, '0'))
)`;

export async function markAsRead(
  db: Kysely<DB>,
  channelUrl: string,
  userId: string,
  throughMessageId?: string,
): Promise<boolean> {
  if (throughMessageId === undefined) {
    const result = await db.updateTable('messenger_members as m')
      .set({ last_read_at: sql<Date>`NOW()`, last_read_message_id: null })
      .where('m.channel_url', '=', channelUrl)
      .where('m.user_id', '=', userId)
      .where('m.state', '=', 'joined')
      .where(sql<boolean>`(m.last_read_at IS NULL OR m.last_read_at <= NOW())`)
      .executeTakeFirst();
    return result.numUpdatedRows > 0;
  }

  if (typeof throughMessageId !== 'string' || !throughMessageId || throughMessageId.length > 11) return false;
  const result = await db.updateTable(['messenger_members as m', 'messenger_messages as msg'])
    .set(eb => ({
      last_read_at: eb.ref('msg.created_at'),
      last_read_message_id: eb.ref('msg.message_id'),
    }))
    .where('m.channel_url', '=', channelUrl)
    .where('m.user_id', '=', userId)
    .where('m.state', '=', 'joined')
    .whereRef('msg.channel_url', '=', 'm.channel_url')
    .where('msg.message_id', '=', throughMessageId)
    .where('msg.created_at', 'is not', null)
    .where('msg.parent_message_id', 'is', null)
    .where(eb => eb.or([eb('msg.is_deleted', 'is', null), eb('msg.is_deleted', '=', 0)]))
    .where(eb => eb.or([eb('m.last_read_at', 'is', null), afterCursor]))
    .executeTakeFirst();
  return result.numUpdatedRows > 0;
}

export const markChannelAsRead = markAsRead;

export async function getUnreadCount(
  db: Kysely<DB>,
  channelUrl: string,
  userId: string,
): Promise<number> {
  return (await getUnreadCounts(db, userId, [channelUrl])).get(channelUrl) ?? 0;
}

export async function getUnreadCounts(
  db: Kysely<DB>,
  userId: string,
  channelUrls: string[],
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (channelUrls.length === 0) return result;

  for (const url of channelUrls) result.set(url, 0);

  const rows = await db
    .selectFrom('messenger_members as m')
    .innerJoin('messenger_messages as msg', 'msg.channel_url', 'm.channel_url')
    .select((eb) => [
      'm.channel_url',
      eb.fn.count<string>('msg.message_id').as('cnt'),
    ])
    .where('m.channel_url', 'in', channelUrls)
    .where('m.user_id', '=', userId)
    .where('m.state', '=', 'joined')
    .where(afterCursor)
    .where('msg.user_id', '!=', userId)
    .where('msg.parent_message_id', 'is', null)
    .where((eb) =>
      eb.or([eb('msg.is_deleted', 'is', null), eb('msg.is_deleted', '=', 0)]),
    )
    .groupBy('m.channel_url')
    .execute();

  for (const row of rows) {
    result.set(row.channel_url, Number(row.cnt));
  }

  return result;
}
