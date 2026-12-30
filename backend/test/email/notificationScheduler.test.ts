import { beforeEach, expect, it, vi } from 'vitest';
import { processNotificationEmail, queueNotificationEmail } from '../../src/email/notificationScheduler.js';
import { eligibleNotifications } from '../../src/notifications/audience.js';
import { scriptedDb } from '../helpers/scriptedDb.js';

const enqueue = vi.hoisted(() => vi.fn());
vi.mock('../../src/config/env.js', async importOriginal => {
  const { env } = await importOriginal<typeof import('../../src/config/env.js')>();
  return { env: { ...env, APP_BASE_URL: 'https://example.invalid', MAIL_NOTIFICATIONS_ENABLED: true } };
});
vi.mock('../../src/email/outbox.js', () => ({ emailPreferenceAllows: async () => true, enqueueEmail: enqueue }));
vi.mock('../../src/email/templates.js', () => ({
  renderTransactionalTemplate: async (_db: unknown, templateKey: string) => ({ templateKey }),
}));
beforeEach(() => { enqueue.mockReset().mockResolvedValue({ inserted: true, outboxId: 42 }); });

async function queued(category = 'mention', channel: string | null = 'private') {
  const rows: Record<string, unknown>[] = [];
  const access = new Map<string, string | null>([['private', 'joined']]);
  const fake = scriptedDb((sql, params) => {
    if (sql.includes('inner join `bom_user`')) return [{ user: 'reader', email: 'reader@example.invalid', lang: 'en' }]; // pragma: allowlist secret
    if (sql.startsWith('insert ignore into `bom_email_notification_queue`')) {
      const columns = sql.split('(')[1]!.split(')')[0]!.replaceAll('`', '').split(', ');
      rows.push({ id: 1, ...Object.fromEntries(columns.map((key, i) => [key, params[i]])) });
    }
    if (sql.includes('from `bom_email_notification_queue`')) return rows;
    if (sql.includes('from `bom_email_notification_state`') && rows.length > 1) return [{ last_event_at: new Date() }];
    if (sql.includes('from `bom_notification`')) return [{ read_at: null, dismissed_at: null }];
    if (sql.includes('from `messenger_channel_policy`') && params.includes('unlisted')) {
      return [{ channel_url: 'unlisted', visibility: 'unlisted', enabled: 1 }];
    }
    if (sql.includes('from `messenger_channels` as `c`')) {
      const url = String(params.at(-1));
      return [{ channel_url: url, custom_type: 'private', state: access.get(url) ?? null }];
    }
    return undefined;
  });
  await queueNotificationEmail(fake.db, {
    type: category, userId: 'recipient', actorId: 'actor', dedupeKey: 'event',
    createdAt: new Date(Date.now() - 3600000),
    payload: { channel_url: channel, message_id: 'message', actor: null, text: 'event' },
  });
  expect(rows[0]).toMatchObject({ notification_user_id: 'recipient', category, channel_url: channel });
  return { ...fake, rows, access };
}

it.each([null, 'banned', 'invited', 'requested'])('suppresses a queued private mention after membership changes to %s', async state => {
  const { db, access, queries } = await queued();
  access.set('private', state);
  await processNotificationEmail(db);
  expect(enqueue).not.toHaveBeenCalled();
  expect(queries.some(q => q.parameters.includes('suppressed'))).toBe(true);
});

it('excludes inaccessible summary candidates before counting them', async () => {
  const { db, rows, queries } = await queued('reply');
  rows.push({ ...rows[0], id: 2, notification_key: 'old', channel_url: 'revoked' });
  await processNotificationEmail(db);
  expect(enqueue).toHaveBeenCalledWith(db, expect.objectContaining({
    templateKey: 'notification-summary', variables: { activityCount: 1, targetUrl: rows[0]!.target_url },
  }));
  expect(queries.some(q => q.parameters.includes('suppressed') && q.parameters.includes(2))).toBe(true);
});

it.each([
  ['mention', 'private', 'joined', true],
  ['invite', 'private', 'invited', true],
  ['invite', 'private', 'joined', false],
  ['reply', 'unlisted', null, true],
  ['reply', 'unlisted', 'banned', false],
  ['direct_message', 'private', null, false],
  ['mention', null, null, false],
] as const)('checks %s in %s for state %s', async (category, channel, state, allowed) => {
  const { db, access } = await queued(category, channel);
  if (channel) access.set(channel, state);
  await processNotificationEmail(db);
  expect(enqueue).toHaveBeenCalledTimes(allowed ? 1 : 0);
});

it('keeps legacy unscoped announcements without granting access to a channel-less mention', async () => {
  const { db } = scriptedDb();
  const announcement = { type: 'announcement', channel_url: null };
  expect(await eligibleNotifications(db, 'recipient', [announcement, { type: 'mention', channel_url: null }])).toEqual([announcement]);
});
