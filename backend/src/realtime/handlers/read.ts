import type { Server, Socket } from 'socket.io';
import { userRoom } from '../rooms.js';
import { getDb } from '../../data/db.js';
import { countChat } from '../studyChatStats.js';
import { markChannelAsRead, getUnreadCount } from '../../messaging/readstate.js';
import { getChannelAccess } from '../../messaging/policy.js';

interface MarkReadPayload {
  channelUrl: string;
  throughMessageId?: string;
}

type Ack = (response: Record<string, unknown>) => void;

// ─── register ─────────────────────────────────────────────────────────────────

/**
 * Register the mark_read handler on the given socket.
 * Called once per connection from server.ts.
 */
export function register(socket: Socket, io: Server): void {
  const user = socket.data['user'] as { userId: string; bomUserId: string | null } | undefined;

  socket.on('mark_read', async (payload: MarkReadPayload, ack?: Ack) => {
    try {
      if (!user) {
        ack?.({ success: false, error: 'not authenticated' });
        return;
      }

      const db = getDb();
      const access = payload?.channelUrl && await getChannelAccess(db, payload.channelUrl, user.userId);
      if (!access || !access.joined || !access.canRead) {
        ack?.({ success: false, error: 'channel membership required' });
        return;
      }

      const changed = await markChannelAsRead(db, payload.channelUrl, user.userId, payload.throughMessageId);
      if (!changed && payload.throughMessageId !== undefined) {
        ack?.({ success: false, error: 'invalid or stale read cursor' });
        return;
      }
      const unreadCount = await getUnreadCount(db, payload.channelUrl, user.userId);
      io.to(userRoom(user.userId)).emit('unread_count_changed', {
        channelUrl: payload.channelUrl,
        unreadCount,
      });

      ack?.({ success: true });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      countChat('read_error');
      ack?.({ success: false, error: message });
    }
  });
}
