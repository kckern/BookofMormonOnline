# Study chat release rehearsal

**Production rollout on 2026-12-30.** Following the staging rehearsal, the
owner approved Study Groups and chat on `bookofmormon.online`. Deploy a fresh
production build. Keep study alert delivery and bot scheduling unchanged.
Keep synthetic data, mock services and rehearsal credentials local.

The receipt table inherits the database collation. Check it matches the
referenced user and channel keys before applying the migrations. A second
rehearsal passed with production's `utf8mb4_0900_ai_ci` and staging's
`utf8mb4_unicode_ci`. The read cursor uses instant DDL. Reverting the app
can leave both additions in place.

## Delivered candidate

The deployed source is local Git tree `d1c1f5f4b956ac6c656da243ee1d27c6a3f22169`
over `dev` at `9c6f87cd`. It includes the changes following review. These
tree IDs identify uncommitted snapshots. The release target is a dedicated
loopback service with built Fastify and Socket.IO, production-mode web
assets, synthetic MySQL data and independent Chromium sessions. The
operator, reader and outsider are synthetic. The browser runner uses a
separate database and services.

### Deployment on December 30, 2026

| UTC | Build | Web entry SHA-256 prefix | Result at 1280×800 and 390×844 |
| --- | --- | --- | --- |
| 10:15 | Candidate | `62510bed32cb000d` | Login returned to the correct discussion. Open invite acceptance and feed-to-reader navigation passed |
| 10:16 | Restricted | `9e32196da84ba2d6` | General chat hidden, invitation created no membership, unlisted feed available |
| 10:17 | Restored | `62510bed32cb000d` | General access restored, original threads readable and unlisted feed available |

The same staging alias served each build with the host settings below.
All three versions matched the ordered snapshot of 27 message IDs, parent
links and the fixed audience policy (SHA-256 prefix `f914922737dc9874`).
The restored UI showed 18 private roots in order and all 8 replies under
the original parents. One unlisted root remained visible. The database
comparison passed again after the last probe at 10:21 UTC.

### Acceptance checks after review

- Six authenticated socket bots sent 36 requests in pairs. Each client
  received all 18 distinct posts once, matching 18 database rows. A bot
  outside the group received no activity and could not post, reply or
  react. The registered study bot gave one deterministic mock response,
  none for the replay and none after removal.
- Both browser widths recovered 100 ordered posts including edits and a
  missed reply. Two deliberate chat acknowledgement losses produced two
  expected timeouts. Each retry produced one receipt and one stored message.
  In two additional Home trials the socket closed after a committed reply
  lost its acknowledgement. Both recovered the draft and sent the same
  client ID. Each had one stored and one rendered reply.
- Two tabs stayed online until final logout. Both devices agreed on the
  unread boundary. A removed reader lost access to existing private posts
  and a held response could not repopulate Home. Two visible private
  notifications disappeared after removal, with no new delivery. An
  outsider saw none. Study sharing produced 0, 1 and 0 alerts for an
  eligible peer as the feature was disabled, enabled and restored.
- The server rejected a noncanonical socket identity. Repeating a targeted
  private invitation retained one pending membership and one alert.
  Shared profiles and live authors excluded private data. A solo group
  remained owner-only. Bot removal rejected a human membership.

The review uncovered additional cases after the first rehearsal. The last
six regression checks failed before correction and passed afterward. They
cover identity, repeat invitations, membership verification after room
setup, Home retry on reconnect, reply counts during delayed edits and
replier avatars. The last corrections were verified by targeted tests and
staging checks without another independent review. Test counts overlap.
The separate Redis presence checks cover a single server. Multi-server
fan-out, hosted infrastructure, real email and external AI were outside
this rehearsal. Reply ID payload size grows with thread length.

## Earlier rehearsal and configuration

The local staging rehearsal used the 2026-12-29 plan and task 10 tree `f1e5c2e9`
over dev `9c6f87cd`. From 08:31 to 08:35 UTC on Dec 30, built Fastify and
Socket.IO ran locally with Node 24, a dedicated synthetic MySQL 8.0.46
database and no TCP Redis. Vite preview served production-mode web builds
with `REACT_APP_LOCAL_BACKEND=true` and `REACT_APP_USE_MESSENGER=false`.
The same staging alias served all three phases at 1280×800 and 390×844.

| Phase | REACT_APP_MESSENGER_HOSTS | Web entry SHA-256 prefix | Observation |
| --- | --- | --- | --- |
| Candidate | `staging` | `6b41d1387c491d08` | Signed-out and signed-in group entry, open invite acceptance, signed-out thread return, exact URL reload and feed-to-reader navigation passed |
| Restricted | `never` | `7b451d0c696e75ac` | General group access and invite enrollment blocked, public unlisted beta available, zero study alerts with producer disabled |
| Restored | `staging` | `6b41d1387c491d08` | Both widths rendered all 18 private roots in order and loaded all 8 replies under their original parents. Beta remained available |

All three snapshots matched on **27 stored IDs and the fixed policy**.
There were zero browser exceptions in these checks. Builds, service changes
and release sign-off remain separate from SC.

Local staging checks used real WebSockets at both widths with two readers
and an outsider. They verified logout, presence changes and one receipt
per unchanged UUID retry. With voluntary sharing, two reads and one
eligible peer, isolated study alert counts were **0 → 1 → 0** across disabled,
enabled and reverted trials. Mail delivery was disabled.

## Disposable migration rehearsal

At 09:03 UTC on 2026-12-30, the local staging operator replayed both SQL
files through a separate administrative connection on a fresh MySQL 8.0.46
database. The copy used synthetic staging definitions and rows for
`messenger_users`, `messenger_channels`, `messenger_members` and
`messenger_messages`. It began without the receipt table or read cursor.

| Checkpoint | Users | Channels | Memberships | Messages |
| --- | ---: | ---: | ---: | ---: |
| Before migration | 3 | 2 | 3 | 27 |
| After `2026-12-29-chat-send-receipts.sql` | 3 | 2 | 3 | 27 |
| After `2026-12-29-chat-read-cursor.sql` | 3 | 2 | 3 | 27 |

At both checkpoints every message ID, parent and channel matched the
original snapshot. Memberships and existing read timestamps were unchanged.
The new receipt table was empty, with primary key
`(user_id, channel_url, client_message_id)`. Both foreign keys cascaded on
update and delete. The nullable `VARCHAR(11)` cursor followed `last_read_at`
and all three cursors were null.

`SHOW FULL COLUMNS` matched staging. The DDL matched after normalizing
redundant explicit `CHARACTER SET utf8mb4` declarations MySQL printed on
copied columns. The operator removed the disposable copy. Both isolated
schemas had previously received the migrations in the same order. No
production writes occurred.

## Rehearsal procedure

1. Take a disposable synthetic snapshot. Check the actual database, grants,
   version and `information_schema.columns` before applying DDL with a
   separate migration account. Never grant DDL to the fixture account.
   Apply `backend/migrations/2026-12-29-chat-send-receipts.sql` **first**.
   Verify the primary key on `(user_id, channel_url, client_message_id)`,
   payload hash and message ID, and both cascading user and channel foreign
   keys. Check existing definitions even if CREATE IF NOT EXISTS succeeds.
2. Apply `backend/migrations/2026-12-29-chat-read-cursor.sql` **second**,
   once. Check for nullable `messenger_members.last_read_message_id VARCHAR(11)`
   after `last_read_at`. Compare membership and message counts to the
   snapshot. The guarded test schema had `utf8mb4_unicode_ci` for receipt
   keys, referenced user and channel IDs, membership URL and read cursor.
   The policy URL uses `utf8mb4_0900_ai_ci`. The public-user lookup applies
   the policy collation to the membership URL for that comparison. Keep the
   two definitions distinct. Verify FK compatibility before migration.
3. Build candidate and restricted assets separately with the values above.
   Use a staging hostname whose first label matches only the candidate.
   Loopback IP and private network hosts always enable general messaging.
   An empty host list falls back to defaults. Check language-prefixed hosts
   and force-on settings. Confirm the served entry digest on each change.
4. Sign in as independent operator, member and outsider. Check open join,
   public approval, private invitation and solo owner isolation. Save a
   restricted local snapshot of channel, message and parent IDs, plus policy.
   Compare roots by `created_at DESC, LPAD(message_id, 11, '0') DESC` and
   group replies by parent. Check links, reactions, unread badges and access
   again after removal, reconnect and sign-in. Exercise same-UUID retry of
   an unchanged payload after dropping the acknowledgement. Require one
   durable row, one receipt, one delivery and no duplicate side effects.
5. For rollback set `STUDY_NOTIFICATIONS_ENABLED=false` on the service,
   restart it and serve restricted assets. Reopen group, thread and invite
   URLs in fresh and signed-in sessions. Check navigation disappears and no
   membership is granted. A UI gate does not revoke server permissions.
   Retain both migrations, all history, read cursors and receipts.
6. In every phase verify `/home/feed` remains unlisted and readable under
   the fixed policy. Members post roots. Authenticated audience readers can
   reply and react but cannot self-enroll or post roots. Check reader routes
   leave the restricted messenger. Restore the candidate on isolated staging
   only, reopen original URLs and compare the complete snapshot and rendered
   order. Keep study notifications off by default.

## Guarded regression runs

Follow the [fixture instructions](../../ux/study-chat/README.md) for SC,
the local marker, minimal table grants and disposable Redis. Start from a
clean shell with only the dedicated test database settings. Define
`PRIVATE_REDIS_SOCKET` as the owned private Unix socket before the presence
run. Require both tests. Never point SC at the staging service. The runner
issues a synthetic operator credential, uses sandbox 1 for socket tests
and sandbox 0 for persisted community GraphQL and integration tests.
Run one command at a time. Integration files execute serially because some
use fixed IDs. Browser specs share one Vite dev server and Fastify process,
with fresh synthetic users and groups per file. The rollback spec uses
local staging and apex aliases to exercise the runtime gate, independent of
the same-host build swaps above. Playwright proxies requests and sockets
and can fall back to polling.

```bash
npm --prefix backend run test:unit -- test/studyChat/target.test.ts
SC browser rollback.spec.ts
SC unit test/realtime test/messaging/policy.test.ts test/messaging/membership.test.ts test/messaging/inviteAuth.test.ts test/messaging/bans.test.ts test/messaging/presence.test.ts test/messaging/community-graphql-auth.test.ts
SC int test/messaging/sendOnce.int.test.ts test/messaging/history.int.test.ts test/messaging/readstate.int.test.ts test/notifications/study-producer.int.test.ts test/messaging/studyPrivacy.int.test.ts
npm --prefix frontend/webapp test -- MessengerContext MessengerController.inprocess messengerShapes studySend studyHistory discussionRead featureFlags HeaderStudyNotifications notificationFold StudyAlertPreferences feedAccess HomeTabs Invitation groupForms.a11y
SC unit test/realtime/sendOnce.test.ts test/notifications/study.test.ts test/notifications/studyAlerts.resolver.test.ts test/notifications/coalesce.test.ts test/notifications/store.test.ts
SC unit test/email/notificationScheduler.test.ts
SC int test/studyChat/fixtures.int.test.ts
SC int test/messaging/bots.int.test.ts
SC unit test/messaging/botResponder.test.ts test/messaging/audienceBots.test.ts test/messaging/studyBots.test.ts test/messaging/study-invite-policy.test.ts
STUDY_REDIS_SOCKET="$PRIVATE_REDIS_SOCKET" SC int test/messaging/presence.int.test.ts
SC browser all
```

The original audit recorded 113 passes and 17 credential-dependent skips.
The delivered candidate ran the credential-dependent cases using a test
operator. Counts below are per invocation. The send-once unit file runs twice.

| Check | Passed |
| --- | ---: |
| Offline target guard | 20 |
| Focused rollback | 2 |
| Realtime and membership unit / persisted community GraphQL | 102 / 9 |
| Receipts, history, read state, privacy and study producer integration | 40 |
| Focused web tests | 191 |
| Send-once and notification unit | 68 |
| Notification scheduler with fake outbox | 13 |
| Fixture cleanup, process isolation and mixed-length ID ordering (review rerun) | 3 |
| Bot registry integration / bot and invitation unit | 11 / 22 |
| Memory and private Redis presence | 2 |
| SC browser all, 15 per viewport | 30 |

The delivered build's full browser run passed 30/30 between 10:17:56 and
10:29:06 UTC on December 30, with a single worker and zero retries. No
required cases were skipped. It included targeted invitation creation,
Home reply recovery, removal with an outstanding response and the covered
mobile discussion. The isolated schema retained no run-prefixed users,
sessions, groups, memberships, receipts or policies. Local staging retained
its three synthetic readers, two channels, three memberships and 27 messages.

Backend typechecking and the server and web builds succeeded. The additional
`SC int test/messaging/community-graphql.int.test.ts` run passed 14 cases.
This suite requires populated synthetic data. It used an English public
listed group with a root and reply, unlisted French and Korean groups, a
shortlink and a registered study bot. All temporary fixtures were removed.

### Earlier browser runs

An intermediate 26/30 run caught assumptions about room readiness and
which group survives revocation. After correcting the assertions, all ten
access and route cases passed on rerun. The last full run above includes
these fixes and the subsequent delivery and privacy changes.

The first successful SC run on Dec 30 from 08:50:55 to 09:00:54 UTC passed all 28
cases with one worker and zero retries. All listed runs finished without
skips. The initial full baseline passed 23/26. Shared history and session
state affected the history, membership and presence checks. Fresh per-file
fixtures cleared all three. The next run passed 27/28. The desktop
moderation action now scrolls into view before opening the intended
reader's menu. Both widths passed on that run. A guarded post-run
count found zero fixture users, sessions, channels, receipts or policies.

During membership reloads the development-only marker
`vite-client-websocket-closed` identifies a page error only when its stack
includes `/@vite/client` and its message matches `/WebSocket.*closed/i`.
Other page errors, including application socket errors, still fail the
test. The marker does not count as a messaging reconnect failure.

After the full run, the fixture ordering regression reproduced lexical
misordering for tied roots with different ID lengths. With the padded
history comparator, the fixture suite passed 3/3 and focused rollback
passed 2/2 at the desktop and mobile widths.

## Repeatable synthetic bot checks

The SC bot commands above exercise the registry, responder and audience
selection without generation. Local staging also exercised the following
paths on the isolated built service. Disable mail and scheduling, remove
external provider credentials, deny external egress and use fresh local
identities and a fresh private channel for each trial.

- For native clients seed `messenger_users.is_bot=1` and joined membership
  only for the intended participants. Use a test-only `MESSENGER_BOT_TOKEN`
  with independent socket.io-client connections, path `/messenger`,
  transport `websocket`, reconnection off and `auth` containing the bot's
  user ID and credential. Count `message_received` and `reaction_changed`.
  Have two members send a root, a reply using its ID and a reaction. An
  outsider must receive none and fail all three writes. Check anonymous
  GraphQL history is empty. Reconnect a member and replay the original
  UUID and payload. Require the same ID and no new broadcast.
- For fan-out use six joined synthetic bots. Give each three distinct
  requests and replay each unchanged. Send via `send_message` with
  `channelUrl`, synthetic `message` and a fresh `clientMessageId` UUID per
  distinct request. Compare acknowledgement IDs with storage and each
  receiver's ID set. Local staging recorded 36 sends, 18 unique requests,
  18 stored rows and 18 deliveries per client.
- Only on the isolated service set `BOT_LLM_MOCK=1`,
  `BOT_REALTIME_RESPONDER_ENABLED=true` and `BOT_SCHEDULER_ENABLED=false`.
  Register one enabled study bot in `bom_bot` with matching messenger user.
  Use an ordinary private group without explicit policy and a synthetic
  operator. Call GraphQL `addBot(token, channel, bot)`, connect the operator
  to the same socket path and send one root. Wait for a single bot event,
  then replay that UUID. Verify one persisted bot reply using
  `messengerMessages(channelUrl)` and the author ID. Call `removeBot`,
  send a new root, wait through the reply window and recheck live and
  persisted counts. Local staging recorded one deterministic Mastra mock
  reply, no replay duplicate and no further reply after removal. No external
  model was used.
- Disconnect all clients, remove only owned rows and discard the isolated
  service settings. Never copy the mock or its credentials into a release.

## Diagnostics and promotion

These are **synthetic scenario counts** supplied from restored local staging
on tree `f1e5c2e9`, 2026-12-30 08:40–08:43 UTC. Service-wide counters were
unavailable.

| Probe | Observed |
| --- | --- |
| Native bot WebSockets | 2 expected outsider send rejections (root and reply), 1 denied outsider reaction, 0 unexpected send rejections |
| Browser acknowledgements | 2 intentionally dropped after commit, one per width. 2 expected deadlines, 0 unexpected browser timeouts |
| Reconnect | 1 bot and 2 browser sockets, 0/3 failures |
| Browser catch-up | 0/2 errors. Each recovered 100 distinct ordered IDs, the edited parent and one missed reply after 35 outage roots |
| Guided synthetic reader | Sent without requesting an acknowledgement. One mock reply and a replay returning the same ID. Excluded from deadline counts |
| Private notifications after removal | Revoked reader went from 2 visible private events to 0, with 0 new saved events and 0 pushes. Outsider saw 0 |

The original stored ID snapshot still matched after these probes. On repeat
runs record revision and UTC window, separating deliberate denials and loss
from unexpected failures. SC emits stage,
spec, viewport and source locations for troubleshooting. Keep raw console
errors, payloads, credentials, invite values, screenshots and traces out of
release evidence.

Hold on any disclosure, unauthorized write, duplicate, gap, stale entry,
missing staging proof, migration mismatch, teardown failure or unexpected
skip. Review the actual promotion revision, target schema, diagnostics and
host list separately. The rehearsal made no production changes.
