import type { Kysely } from 'kysely';
import type { DB } from '../../codegen/db.js';
import { notificationAudience } from '../messaging/policy.js';

const scoped = new Set(['mention', 'reply', 'reaction', 'study', 'direct_message', 'invite']);
type Target = { type: string; channel_url: string | null };

export async function eligibleNotifications<T extends Target>(db: Kysely<DB>, userId: string, items: T[]): Promise<T[]> {
  const urls = new Set<string>();
  for (const item of items) {
    if (scoped.has(item.type) && item.channel_url) urls.add(item.channel_url);
  }
  const audience = await notificationAudience(db, userId, [...urls]);
  return items.filter(({ type, channel_url }) => {
    if (!scoped.has(type)) return true;
    const access = channel_url && audience.get(channel_url);
    if (!access) return false;
    if (type === 'invite') return access.invited;
    if (type === 'study' || type === 'direct_message') return access.joined && access.canRead;
    return access.canRead;
  });
}
