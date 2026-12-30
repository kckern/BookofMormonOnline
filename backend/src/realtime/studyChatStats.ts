// Bounded process-local counters. Neither IDs nor request data enter the log.
const clientSignals = ['ack_ok', 'ack_missing', 'history_error', 'recovered', 'feed_error', 'reconnect'] as const;
type ClientSignal = typeof clientSignals[number];
type Counter = ClientSignal | 'ready' | 'connected' | 'disconnected' | 'auth_denied' | 'sync_error'
  | 'history_page' | 'thread_read' | 'group_created' | 'invite_accepted' | 'group_error' | 'dm_stored'
  | 'attempts' | 'stored_root' | 'stored_reply' | 'bot_stored' | 'broadcast' | 'replay'
  | 'denied' | 'limited' | 'invalid' | 'send_error' | 'after_store_error' | 'slow_send'
  | 'feed_request' | 'feed_server_error' | 'edit_error' | 'delete_error' | 'read_error' | 'reaction_error';

let counts: Partial<Record<Counter, number>> = {};
let timer: NodeJS.Timeout | undefined;

export function countChat(key: Counter): void {
  counts[key] = (counts[key] ?? 0) + 1;
  timer ??= setTimeout(flushStudyChat, 60_000).unref();
}

export function flushStudyChat(): void {
  if (!timer) return;
  clearTimeout(timer);
  timer = undefined;
  console.info(JSON.stringify({ component: 'study_chat', ...counts }));
  counts = {};
}

// Only authenticated sockets get a listener. Browser reports are best effort,
// capped per connection and never allowed to increment server-side counters.
export function clientReporter() {
  let resetAt = 0;
  let reports = 0;
  return (signal: unknown) => {
    if (!clientSignals.some(key => signal === key)) return;
    const now = Date.now();
    if (now >= resetAt) {
      resetAt = now + 60_000;
      reports = 0;
    }
    if (++reports <= 30) countChat(signal as ClientSignal);
  };
}
