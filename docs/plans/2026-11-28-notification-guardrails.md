# Notification guardrails: wiring plan

Status: WIRED ON DEV (not deployed to prod), 2026-11-28, using the recommended defaults below. Backfill not run. Spec: `docs/specs/2026-08-06-notifications-architecture.md` §6.

## What exists

`backend/src/notifications/coalesce.ts` (11 tests in `backend/test/notifications/coalesce.test.ts`,
type-checked, no DB). `coalesceNotifications(items, tiers = TIERS)` takes the final
`NotificationDTO[]` and returns `{ items, overflow }`:

- Folds `(type, message_id)` for types whose tier says `coalesce` (reactions today), newest first,
  with `count`, distinct `actors`, and `member_ids` (every folded public id).
- Reads as read only when every member is read.
- Caps each low-tier type independently to its newest N groups and reports the dropped count.
- High-tier types (reply, mention) and any unknown future type are never folded or capped.
- Tiers live in one `TIERS` table, so tuning needs no change to the merge.

## What is wired (dev only; prod unchanged until the next prod push)

- `getNotifications` runs the merged feed through `coalesceNotifications`, then the 50-item cap. `notifications(all: true)` lifts the per-type cap (the "+N more" expand); `notificationOverflow` returns how many items the caps hide.
- `Notification` gained additive `count`, `actors`, `member_ids`. Old clients are unaffected.
- `markNotificationRead` resolves the folded group server-side and marks every member id. `getUnreadNotificationCount` counts folded groups, so the badge matches the list.
- Frontend: `foldIncomingNotification` (8 tests) folds a later same-target reaction into the existing bell item with no new item and no extra badge; the bell shows "+N more" that loads the uncapped list.

Tested: 11 + 8 unit tests, the existing notification suite under the real service env, full webapp suite (2,411 passed). NOT tested: the mark-read write path and live push end to end, because dev is read-only (`SANDBOX=1`).

Label `notifications_more` ("+$1 more") has no `labels` row yet, so every language shows the English fallback until KC approves and applies a row.

## Defaults chosen (the spec left these open; change in `TIERS`)

| Type | Tier | Folded | Cap |
|---|---|---|---|
| reply, mention | high | no | none |
| reaction | low | by target message | 5 groups |
| invite | low | no (each is a different channel) | 5 |
| anything else | high | no | none |

Window: all-time within the existing 30-day lookback (no rolling sub-window).

## Wiring steps (1-5, all applied on dev; each is reversible)

1. **Read path.** In `getNotifications`, run the merged list through `coalesceNotifications` and
   return `items`. Add additive GraphQL fields to `Notification`: `count: Int`, `actors:
   [MessengerUser]`, `member_ids: [String]`, and a `notificationOverflow` field (or a per-type
   `overflow` on the list) for the "+X more" row. Additive only, so old clients keep working.
2. **Mark read.** `markNotificationRead(notificationId)` must mark every id in the item's
   `member_ids`. Simplest: accept the newest id and resolve the group server-side by `(type,
   message_id)`; do not trust a client-supplied id list.
3. **Unread badge.** `getUnreadNotificationCount` must count the same units the list shows
   (folded groups), or the badge and the list disagree. Decision below.
4. **Live push (done client-side).** The first event on a target pushes as today. The frontend folds a
   later same-target reaction into the existing bell item (`foldIncomingNotification`) instead of
   prepending another, so no new socket event or contract change was needed. The next fetch is
   authoritative either way. High tier always gets its own item.
5. **Frontend (done).** The bell renders the server-built text ("Bo and 2 others reacted…") and a
   "+N more" row for capped items.

## Decisions (defaults applied; change `TIERS` or revert the commit to undo)

1. **Caps:** reaction 5 and invite 5 acceptable, or different numbers?
2. **Badge unit:** folded groups (applied: matches what the bell shows) or underlying events?
3. **"+X more":** expand inline (applied) or navigate to a full notifications page?
4. **Backfill:** `backend/scripts/backfill-notifications.ts` (all users, idempotent) is still held for you
   to run as a rollout. It writes real rows to production, so I have not run it.

## Not in this plan

Phase 1.b (retire the `messenger_users.metadata` read-state fallback) and the `notifyMany()`
fan-out for group, group-admin and sitewide types. Both depend on the backfill having run.

## Verification limits

Dev now has a read-only database user, so write paths cannot be integration-tested here. The module is
pure and fully unit-tested; the wiring steps need a write-capable environment for the mark-read and
live-push tests.
