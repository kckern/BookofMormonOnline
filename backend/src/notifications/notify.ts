import type { Kysely } from 'kysely';
import type { DB } from '../../codegen/db.js';
import { getBus } from '../realtime/RealtimeBus.js';
import { userRoom } from '../messaging/notifications.js';
import { persistNotification, rowToDTO, type PersistNotificationInput } from './store.js';
import { env } from '../config/env.js';
import { queueNotificationEmail } from '../email/notificationScheduler.js';
import { eligibleNotifications } from './audience.js';

// Durable write + best-effort in-app push. Emits only when a NEW row was inserted,
// so retries and double-fired socket handlers never double-notify.
// NOTE (SANDBOX): when env.SANDBOX is on, sandboxDialect makes the insert always
// report inserted:false (writes are suppressed), so we can't distinguish a fresh
// event from a dup — emit unconditionally in sandbox so live UX still works.
// In production, emit is coupled to a successful durable write; a failed insert
// suppresses the push, and the next getNotifications fetch is the recovery path.
export async function notify(
  db: Kysely<DB>,
  input: PersistNotificationInput,
): Promise<void> {
  const target = { type: input.type, channel_url: input.payload.channel_url };
  if (!(await eligibleNotifications(db, input.userId, [target])).length) return;
  const createdAt = input.createdAt ?? new Date();
  const { inserted } = await persistNotification(db, { ...input, createdAt });
  if (!inserted && !env.SANDBOX) return; // in sandbox, still emit (insert is always suppressed there)
  const dto = rowToDTO({
    type: input.type,
    dedupe_key: input.dedupeKey,
    payload: input.payload,
    created_at: createdAt,
    read_at: null,
  });
  if (!(await eligibleNotifications(db, input.userId, [dto])).length) return;
  getBus().emit('notification_received', userRoom(input.userId), dto);
  // Email is deliberately optional and opt-in. Failure here must never roll
  // back or suppress the durable in-app notification.
  try {
    await queueNotificationEmail(db, input);
  } catch (error) {
    console.error('[notification-email] enqueue failed:', error);
  }
}

export type NotifyManyInput = Omit<PersistNotificationInput, 'userId'> & { userIds: string[] };

/**
 * Fan one event out to several recipients (architecture spec §3.2a). A thin loop
 * over notify(): each recipient gets its own idempotent row and socket push, and
 * one recipient's failure never stops the rest. Returns how many calls threw.
 */
export async function notifyMany(db: Kysely<DB>, input: NotifyManyInput): Promise<{ failed: number }> {
  const { userIds, ...rest } = input;
  let failed = 0;
  for (const userId of new Set(userIds)) {
    if (!userId) continue;
    try {
      await notify(db, { ...rest, userId });
    } catch (error) {
      failed++;
      console.error('[notifyMany] recipient failed:', error);
    }
  }
  return { failed };
}
