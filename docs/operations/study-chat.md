# Study Groups monitoring

On the homeserver, run `python3 scripts/study-chat-health.py 1h` from the
repository. It uses the existing production SSH helper, verifies the host
key and removes the temporary credentials on exit.

Alternatively, use the production SSH alias configured as in
[crawler telemetry](crawler-telemetry.md). The script queries loopback only.

```sh
ssh bom 'python3 - 1h' < ops/telemetry/study-chat.py
```

Use 15m for rollout checks or 6h, 24h and 7d for usage. With a local
VictoriaLogs tunnel, run `python3 ops/telemetry/study-chat.py 1h`. No app
login is needed. Keep port 9428 private.

## Read the counters

Each backend process emits a single JSON line per active 60-second window
and flushes on graceful shutdown. Only nonzero counters appear. Idle
processes emit nothing. A crash can lose the last partial window.
Counts have no message content, user, socket, channel, invite or message IDs.
No browser analytics service receives these events. The shared VictoriaLogs
instance has a 30-day retention target and a 2 GiB disk limit.

- Start by checking fresh app logs and a recent summary. A quiet report
  cannot establish health. Open a public discussion and check again after
  90 seconds. If app logs are missing, check Vector, VictoriaLogs health
  and dropped-row counters before interpreting trends.
- History pages and thread fetches include retries and pagination. Group
  creation excludes DMs. Stored roots and replies count new human socket
  writes outside DMs. Bot socket posts and DMs have separate counters.
  Scheduled bot posts use a different path. Counts measure activity,
  including multiple tabs, without tracking individual readers.
- Compare attempts with new writes, replays, refusals and failures across
  several complete windows. A replay returns the original stored message.
  A broadcast records the server issuing the event. It cannot confirm
  delivery to each device. After-store failures can overlap stored writes.
- Investigate any after-store failure, persistent gap between writes and
  broadcasts, rising send errors, room sync failures or history errors.
  `slow_send` counts sends taking at least five seconds. Browser reports
  distinguish successful acknowledgements, missing acknowledgements,
  reconnects, history recovery and UI errors. They are best effort, capped
  at 30 per connection per minute and can be absent during an outage.
  A missing acknowledgement alone does not prove loss. A replay can recover
  a committed message. Confirm with the read-only integrity check below.
- Reproduce retries, dropped acknowledgements and revocations only against
  the isolated [browser suite](../../ux/study-chat/README.md). If delivery
  is broken, pause promotion or use the [deployment rollback](../reference/deployment.md).
  Keep both additive migrations and all receipts intact.

## Investigate an interval

Open [VMUI](http://127.0.0.1:9428/select/vmui/) via the SSH tunnel.
Set a short time range and run either LogsQL query.

```text
_stream:{container_name=~"bookofmormon-online-.*"} "study_chat" | unpack_json from _msg | filter component:="study_chat" | stats by (_time:5m) sum(stored_root) roots, sum(stored_reply) replies, sum(replay) retries, sum(ack_missing) missing, sum(recovered) recoveries
```

```text
_stream:{container_name=~"bookofmormon-online-.*"} "study_chat" | unpack_json from _msg | filter component:="study_chat" | filter send_error:>0 OR after_store_error:>0 OR history_error:>0 OR sync_error:>0 OR feed_server_error:>0 OR feed_error:>0 OR group_error:>0
```

Run this occasional integrity check on a read-only connection. A receipt
must reference a message by the same author in the same channel. Review
deletion or moderation activity before interpreting a missing row.
This check cannot see a send that never reached the server.

```sql
SELECT COUNT(*) AS receipts,
       COUNT(*) - COUNT(m.message_id) AS unmatched
FROM messenger_send_receipts r
LEFT JOIN messenger_messages m ON m.message_id = r.message_id
  AND m.channel_url = r.channel_url AND m.user_id = r.user_id;
```
