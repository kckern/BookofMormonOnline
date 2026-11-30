# Product backlog (repo-derived)

> Ticket-level source of truth is ClickUp (space BoMOnline → doc "BoM Online — Engineering Knowledge Base": ordered autonomous backlog, decisions, ticket→commit ledger, conventions). This file is the repo-side view built from `docs/` + code; the two were cross-checked on 2026-11-29.

**Built:** 2026-11-29, from the repo alone (the ClickUp board is stale and unreadable). `dev` @ `a623933e`.

**Method.** About 330 docs were inventoried: `docs/plans` (117), `specs` (68), `audits` (83), `bugs` (29), `handoffs` (3), `docs/superpowers` (32), and `reference/messenger-backlog.md`. I skimmed headings and status lines, not full bodies. I then checked each verdict against code, flags and `git log`. Source TODO/FIXME/XXX/HACK markers were grepped across `frontend/webapp/src`, `frontend/next` and `backend/`.

**Confidence.**
- Rows marked *verified* were checked against a code symbol, file, flag or commit.
- Rows marked *by doc* rest on the doc's own status line.
- Rows marked *unverified* are listed as such. Do not close those without a look.
- Audits and bugs are point-in-time reports. They count as "done" when their fixes landed. The ones not individually listed are covered by the grouped rows in section D.

Sizes: S is under 1 day, M is 1 to 3 days, L is a week or more. Value is user-visible: H, M or L.

---

## A. Genuinely open (sorted by value / size)

| ID | Title | Area | Evidence it is open | Size | Value | Blocker / decision |
|---|---|---|---|---|---|---|
| B-001 | Feed UX Phase 1: "new since your last visit" divider, pinned daily-opener hero, reply counts and recency on root cards | Community / feed | `docs/plans/2026-11-29-feed-ux-design.md` says "proposal, nothing implemented". Only the P0 reachability fix shipped (`c2bc4a41`), and flag `communityFeed` is at 100. | M | H | None for the P0-adjacent items. KC picks which of the design's phases to build. |
| B-002 | Feed replies have no socket delivery for other viewers (messenger-backlog #12) | Messenger / realtime | No feed or homethread push in `backend/src/realtime/`. KC's realtime directive is socket push, not polling. | M | H | None. |
| B-003 | Edit-path mentions: `EditMessagePayload` has no `data` field, so editing can't add or change mentions (backlog #4) | Messenger | `backend/src/realtime/handlers/message.ts:58-63`. Mentions are only parsed on send (`:171-183`). | S | M | None. |
| B-004 | Reading-plan one-active-plan race: add `UNIQUE (owner, status(6))` (prod audit PR-3) | Reading plans | `backend/src/graphql/resolvers/readingplan.ts:62` is still a TODO. | S | M | The prod `bom_app` account has no DDL. A migration through the admin login is needed. |
| B-005 | Prune dead controller helpers (backlog #9) | Messenger frontend | `declineInvitation` in `MessengerController.js:982` has no caller outside the file. | S | L | None. |
| B-006 | Presence is per-user, not per-socket. A multi-tab close broadcasts a false offline; there is no cross-replica fan-out (backlog #8) | Messenger | `backend/src/messaging/presence.ts` falls back to an in-process Set when `REDIS_URL` is unset, and prod has no Redis (memory note). | M | M | Do you want Redis on prod? Single-instance prod makes this cosmetic. |
| B-007 | Moderation: name the report-queue SLA and on-call destination | Community / ops | `docs/audits/2026-08-29-chat-studygroup-reactivation-readiness.md:137,325` ("Open operational item"). | S | M | KC decision (see E). |
| B-008 | Notifications: deploy the guardrails and run the all-users backfill, then retire metadata read-state (phase 1.b) | Notifications | `docs/plans/2026-11-28-notification-guardrails.md` says "WIRED ON DEV (not deployed to prod)... Backfill not run". `backend/scripts/backfill-notifications.ts` exists. | M | H | KC go-ahead for the backfill and the prod deploy. |
| B-009 | Re-enable chat, study and social on prod. The Reformers bots have been silent since 9/7; the budget guard needs Redis. | Social | Memory note `chat_reactivation_state_2026_11_28`. The audit's verdict is "CONDITIONAL GO... HOLD autonomous posting". The prod discussion scheduler was reported live on 2026-09-04, so reconcile this first. | M | H | KC go, plus the Redis or budget-guard decision. |
| B-010 | Theology view: replace placeholder data and ship | Theology | `features.yml`: `theology` rollout 0 ("scaffold with placeholder data"). `views/Theology/Theology.data.js` is hand-written data. | L | M | Content authoring, and KC's priority call. |
| B-011 | NY/PA 1820s History archive: ingest the data | History | `features.yml`: `history1820s` rollout 0, "no rows in prod `bom_xtras_history`". | M | M | Content or data from the workspace repo, then a prod write. |
| B-012 | Passage Notes (reader notes panel): finish and review | Reader | `features.yml`: `passageNotes` rollout 0 ("WIP, unreviewed"). `Page/noteRefs.js` and `docs/specs/2026-08-04-note-reference-links.md` exist. | M | M | Review. Is this still wanted? |
| B-013 | Map story tile: widen the rollout from 25% | Home / Map | `features.yml` `mapStoryTile` is 25. `docs/plans/2026-11-28-map-story-tile-overhaul.md` says its Phase 2 was "implemented, uncommitted". Check `git log` for the Phase 2 commit before widening. | S | M | Soak result; KC go. |
| B-014 | Delete dead `History/docs.js` (3,493 lines, no importer) and `attributeReporter` | History | `docs/specs/2026-11-29-history-design-system.md` §7, "Phase 0: done except...". | S | L | None. |
| B-015 | Source TODO: `MapPanel.js:226` bug, `prevMapType` is not set correctly | Map | Marker in source. | S | L | None. |
| B-016 | Source TODO: Map mobile drawer (`Map.js:169`) | Map | Marker in source. | M | M | Design. |
| B-017 | Source TODO: live unread count in `StudyChat.js:783`, loading placeholder at `:908` | Study | Markers in source. | S | L | None. |
| B-018 | Source TODOs: Study highlights from thread (`Study.js:232,248`), link faces and names (`Study.js:712`) | Study | Markers in source. | M | L | None. |
| B-019 | Source TODOs: Home Community "Refresh Home" (`Community.js:643`) and metadata variables (`:452,694,728`) | Home | Markers in source. | S | L | None. |
| B-020 | Source TODOs: Profile failed-logout handling (`Profile.js:51`), ProgressBox completed lookup (`ProgressBox.js:255`) | Profile | Markers in source. | S | L | None. |
| B-021 | Search i18n: the `search_many_results` label has no `$1` placeholder and is not routed through `label()` | Search | `views/Search/Search.js:117`. | S | L | A label seed row (DB write). |
| B-022 | Cache the Bearer token lookup in Redis (`context.ts:92`) | Backend perf | TODO in source. | M | L | Needs Redis. |
| B-023 | Theater and app plumbing TODOs: ambient-value loading (`Theater.js:1082`), first-load detection (`appController.js:262`), commentary domain check (`Utils.js:785`) | Misc | Markers in source. | S | L | None. |
| B-024 | Per-language sitemaps | SSR / SEO | Memory note `ssr_seo_pass_complete`: "only per-language sitemaps still deferred". *Unverified* in code. | M | M | None. |
| B-025 | Re-verify the 15 prod-audit P1s (A3 to A6, C-1 to C-5, M-4 to M-7, PR-1/2/4, P-3) | Security | `docs/audits/2026-08-05-prod-audit-summary.md` closes only Wave 1 (P0s) and A2. Partial evidence: the rate-limit plugin is registered (`backend/src/index.ts:141`), the P-4 size guard exists (`userprofile.ts:129`), and the soft-delete purge exists (`messaging/retention.ts`). The rest is unchecked. | M | M | None. This is a verification task. |
| B-026 | Owner-side prod infra items from the security audit: an admin credential rotation, prod branch protection, self-hosted runner isolation, a mutable image tag | Infra | Memory note `security_audit_2026_09_08`. The audit doc itself is kept out of this public repo. | M | M | Owner action (see E). |

*Everything outside the P0s is untouched in code unless noted. B-015 to B-023 are the full set of TODO markers in the three source trees. `frontend/next` has none.*

---

## B. Partial (what remains)

| Item | Done | Remains | Evidence |
|---|---|---|---|
| Post content model redesign (anchor + `content_refs`) | Phases 0 to 2 and 5; human posts now derive refs server-side. | Phase 4: backfill, then drop the legacy `link_*` columns and `messenger_highlights`. Dual-write continues. | `docs/superpowers/plans/2026-09-03-post-content-model-redesign.md` status block; `backend/scripts/backfill-content-refs.mjs`. |
| Notifications framework | Table-backed `bom_notification`; coalesce and value tiers wired on dev. | See B-008: prod deploy, backfill, metadata read-state retirement. | `backend/src/notifications/`; `docs/plans/2026-11-28-notification-guardrails.md`. |
| Timeline grid | Design-system pass and SVG layer model on the branch. Legacy Leaflet timeline is what dev runs. | Merge or abandon `feat/timeline-grid`; the grid was pulled from dev as "not ready". | `git branch -a` shows `feat/timeline-grid`; commits `5b167501`, `f7c935ea`; `docs/reference/timeline-grid-handoff.md`. |
| Map story tile | All nine tasks of the 08-08 plan shipped; Phase 1 `d00c77be`; phone placement `4c672d2a`. | Phase 2 commit state (see B-013), and rollout 25% to 100%. | `docs/plans/2026-11-28-map-story-tile-overhaul.md`. |
| History section design (11-28) and design system (11-29) | Design system shipped: `views/History/ds/*`, tokens, `layout-check.mjs`, CI vitest step. KC chose to keep the heatmap and not build LifeStrip. | `docs.js` deletion (B-014). Phase 5 of the 11-28 plan, cross-archive person pages and a place lens, "needs KC scope decision". | `docs/specs/2026-11-29-history-design-system.md` §7; commits `001eac85`, `68004990`. |
| Fax geometry remediation | Audit and tooling in `backend/scripts/fax-*`; index-drift fix; viewer promoted to prod frontend-only (`8a93aae6`). | The 07-27 incident report says "Active incident; production state is not certified". Whether prod is now clean is *unverified*. | `docs/audits/2026-07-27-fax-geometry-remediation-incident-report.md`. |
| Witness quote attribution | Design validated; handoff written. | The data rewrite is 404 UPDATEs in the workspace repo, "not yet run". Nothing in this repo shows it ran. *Unverified.* | `docs/plans/2026-07-23-witness-quote-attribution-HANDOFF.md`. |
| Reformers discussion quality | The scheduler is live on prod (2026-09-04 handoff). | `docs/specs/2026-09-04-reformers-discussion-quality.md` says "spec → implementing". Check which quality gates landed. *Unverified.* | `scripts/dryrun-discussion-quality.mts` exists. |
| Messenger backlog items 6 and 7 | Both look addressed. | Run `backend/test/messaging/readstate.test.ts` (#6). For #7, no `durationFormat` is left in the source, so the crash is probably gone; confirm in a browser. *Unverified.* | `docs/reference/messenger-backlog.md`. |
| Prod-audit Wave 1 | P0s closed (`cc793e3f`, `0f71c72c`, `1aa9ebde`); A2 closed (`673faf2b`). | The P1 verification in B-025. | `docs/audits/2026-08-05-prod-audit-summary.md`. |
| Prod audit and cutover docs, 08-05 to 08-29 | The cutover is live (memory: 2026-09-01). | These docs still carry unchecked checkboxes: `plans/2026-08-05-prod-cutover-runbook.md`, `plans/2026-08-05-dev-to-prod-final-review-plan.md` ("review NOT yet executed"), `plans/2026-08-05-prod-audit-execution-plan.md`. | Mark them historical (see D). |

---

## C. (merged into D)

Superseded items are listed in section D with what replaced them.

---

## D. Done or stale: safe to close

**Messenger backlog (`docs/reference/messenger-backlog.md`)**

| Item | Verdict | Evidence |
|---|---|---|
| #1 `shapeReacters` | DONE | Annotated FIXED in the doc. |
| #2 `replyCount` snake/camel | DONE (verified) | `models/messengerShapes.js:79` maps `reply_count` to `replyCount`; a test covers it. |
| #3 `limit: 30` hardcode | DONE (verified) | `MessengerController.js:598` takes `opts.limit \|\| 30`. |
| #5 call poll | DONE | Removed with the voice calls in `26b51d0b`. |
| #10 `_normalizeMessage` 4x per event | DONE (verified) | `message_received` no longer calls it repeatedly (grep count 0 in the handler). |
| #11 metadata wholesale replace | DONE (verified) | `updateUserMetadata` in `backend/src/messaging/users.ts:317-340` merges `{...base, ...metadata}`. |

**Plans and specs, by group**

| Group | Verdict | Evidence |
|---|---|---|
| Backend tests (`2026-01-13-*`), regression suites (`2026-06-09-graphql-regression-test-suite`, `2026-06-10-mutation-websocket-test-suite`), `backend/test/` | DONE | Spec status "Implemented 2026-06-09"; suite in `backend/test/`. |
| Backend modernization, greenfield backend and slices (`2026-06-09-*`, `2026-01-13-backend-modernization`) | DONE | `backend/` is live. The old `src/` is in `_deprecated/`. |
| Messaging platform, messenger contract/roadmap, GraphQL surface, context provider, Sendbird parity, deprecate-sendbird-bridge | DONE | Roadmap says "P1 + P2 DONE"; spec says "Implemented 6229e2a1..f28d9a9f"; no `appController.sendbird` references remain in `frontend/webapp/src`. |
| Social hardening (`2026-06-12-*`) | DONE | `82a0f74f`, `d076ae4e`. |
| utf8mb4, profile-image upload and SSOT, `profile-image-cleanup` | DONE | Merge `5a3c2c2` / `45792f9`; memory note. |
| Page comments P1/P2, scroll manager, read-view whiplash, theater perf | DONE | Spec statuses "Implemented". Manual-browser checklists are still ticked as pending in the plans. |
| Next.js SSR migration plus all `2026-08-27-*` and `2026-08-28/09-0x` SSR specs and plans (cutover, SEO pass, crawlable scripture, Korean, og thumbnails, bot suite, gating redesign, host allowlist, cutover nav gating) | DONE | `frontend/next/` with `app/read`, `app/og`, `app/preview`; `middleware.ts`; memory notes confirm prod live 2026-09-01. |
| React 18 upgrade spec (2026-09-24) | SUPERSEDED, DONE | `frontend/webapp/package.json` is on React 19.3; merge `ce685e01` "React 19, react-router 7, no CRA". |
| React-router 5 to 7 spec (2026-09-25, "blocked") | SUPERSEDED, DONE | `react-router-dom ^7.18.4`; merge `ce685e01`. |
| Controller state migration and context migration (07-13, 07-15, plus blast-radius audits), openRows single truth, page-view remediation, WP-A/WP-B | DONE (by doc and CLAUDE.md) | CLAUDE.md describes per-view controllers as the architecture. Page-view audit and spec statuses are "DECIDED & PLANNED". Not re-verified per task. |
| Dark mode overhaul and coverage audit | DONE (by doc) | Dark-mode commits in the log. |
| Chiasmus overhaul and rounds 1 and 2, Bible cross-reference overhaul and pass 2, Bible analysis UX fixes, names view, xrels-everywhere | DONE | Chiasmus plan: "executed 2026-07-16... all 17 tasks". Related commits on dev. |
| Home sampler redesign, wave1 tiles, unified tabbed home, home-tile UI tweaks, two-layer cache and CTA, up-to-par, matters home tiles, production-readiness, followups | DONE | Spec "Implemented 2026-07-16"; tweaks "All four implemented"; followups `CLOSED 2026-11-28` (`docs/audits/2026-11-28-home-tiles-followups-closeout.md`); shipped to prod `a2ece831`. |
| Matters: objects view, objects-to-matters, filter detail column, filter panel, breadcrumb design system, faceted toolbar, popup UI | DONE | Filter-panel and breadcrumb commits; `views/Matters`; SSR of Matters `9f9a67ae`; `docs/reference/filter-panel.md`. |
| Facsimiles: viewer fixes, render API, DOM highlight, multi-edition verse tile, mobile drawer ("COMPLETE"), mobile infinite scroll, page-turn animation, tile thumbnail, verse inspector, verse modal cross-page height | DONE | `FaxPageFlip.jsx`, `FaxScrollPageRow.jsx`, `FaxVerseCutout.jsx`; viewer promoted `8a93aae6`; page-turn fix `97361d13`. The two "design / prototype in progress" status lines are stale. |
| ATV: parser rewrite ("COMPLETE"), phases 2 and 3, prose-body crops, textual-variants UX | DONE | `fd26e2ae`, `c53f0ad4`, `c8e8c2ed`; ATVHeader/ATVApparatus in the drawer. |
| Fax data remediation, relabel and drift fixes, geometry rebuild | DONE (drift), see B for the incident | Relabel handoff: "fixed 91.7% coverage, 0 drift"; drift bug "FIXED & verified". |
| Witnesses: sources archive, view UX fixes, single-witness layout, data model | DONE | `views/History/Witnesses.js` and related files in `views/History/`. |
| History hub redesign (07-29 and 08-09), archive tiles, translation, reception quotes, lost-116 tile | DONE | `618cdd22` and `001eac85`; `views/History/sections.js`; ds shipped 11-29. |
| History section design (11-28) | SUPERSEDED | Replaced by `docs/specs/2026-11-29-history-design-system.md`. Residue is in B. |
| Custom reading plans | DONE (by doc and code) | `backend/src/readingplan/*` (generate, pace, scope, slice); `ReadingPlanTile`. The plan-race TODO is B-004. |
| Reader siderail spec | DONE | `ReaderSideRail`/`SideRail` present in `views/Page` or `views/Read`. A weak match, so *unverified* in detail. |
| Study CLI, study-cli refactors, wave1 authz remediation | DONE | `scripts/study.cli.mjs`, `scripts/study/`; `59e5d325`. |
| Analytics adapter | DONE | Merge `9b422ab1`. |
| Auth provider abstraction (phase 0) | DONE for Phase 0 | `backend/src/auth/authProvider.ts`, `providers/opaqueTokenProvider.ts`. |
| Transactional email and password reset | DONE | `673faf2b`; `backend/src/email/`. |
| Notifications architecture spec | PARTIAL (see B) | |
| Semantic search: decision, self-hosted, topical search, keyword-first, Qdrant, multi-entity, highlighting | DONE | `topicalSearch` rollout 100 in `features.yml`; `1d7e69c6`, `ce9a740e`; memory note says keyword-first with semantic fallback. The Qdrant phase-1 plans are superseded by the self-hosted decision. |
| Entity URL presentation model, entity standalone pages, SSR bare-slug resolution | DONE | Spec "Implemented 2026-09-24"; `views/Entity/`. |
| Front-door user journeys, go-to-market readiness, feature flags | DONE (surfacing); the flags that stay dark are in A | `ba28eb80`; `models/flags.js`; `features.yml`. |
| Prod ops and cutover, blue-green deploy, single-image cutover, ALB retirement, RAM-only secrets, IMDS | DONE (ALB, RAM-only), SHELVED (IMDS) | ALB plan says "DONE 2026-10-31"; IMDS plan says "SHELVED... KC: forget IMDS". `931e5729`, `ba154972`. |
| Identity and avatar consolidation | DONE (by doc) | Not individually verified. |
| Abandoned-branch spikes (`specs/2026-05-09-*`): audio-read, people-network, time-grid, bompage-field-cache, facsimile overhaul | ABANDONED | Each is labeled "Abandoned" or "preserved for revival" (`30b63174`). The facsimile overhaul is superseded by the 2026-07 viewer work. Revival candidate: `bompage-field-cache` (resolver perf), size M, value L. |
| Map specs of 2026-05-22 (event URL routes, panel fence-vs-post, story animation) and `2026-07-18-map-story-tile-animated-design` | DONE (by doc and the map-story tile shipped) | Approved specs; map-story tile shipped. |
| Deep-link init fixes and follow-ups (05-15) | DONE (by doc) | Not re-verified. |
| Missing GraphQL resolvers, privacy-model carryover, messaging reconciliation, frontend integration (06-10, 06-11 audits) | DONE (by doc) | Superseded by the greenfield resolvers. |
| Sendbird replacement launch readiness (07-06) and the messenger socket audits | DONE | Memory: room-sync gap FIXED 2026-07-06. |
| Timeline specs (world-class UX, object model, production-ready, migration design, adversarial loop and grid audits) | PARTIAL / pulled | See the Partial table. |
| Prod incidents and bugs (`docs/bugs/*`) | DONE | The 2026-06 to 2026-10 bug docs describe fixes already landed. Examples: service-worker stuck on SSR (fixed 2026-09-02), the CPU incident (2026-10-30), profile-photo reverts, section-links bounce. A few bug docs have no explicit "Fixed" line. Treat them as closed unless they recur. |
| Dated plans with unticked checkboxes that are for finished work | STALE | Many plans keep `- [ ]` steps after shipping, for example the 07-16 Wave-1 tiles and `2026-10-15-home-tiles-production-readiness`. Do not read their checkboxes as backlog. |

---

## E. Needs a decision from KC

1. **Reactivate chat, study and social on prod (B-009).** It needs Redis or another budget guard for bot LLM spend. Is the plan still "awaiting your go"?
2. **Notifications (B-008).** May we deploy the guardrails to prod and run the all-users backfill?
3. **Feed UX scope (B-001).** Which phases of `docs/plans/2026-11-29-feed-ux-design.md` should be built, and in what order?
4. **Dark features (B-010 to B-012).** Should Theology, the NY/PA 1820s archive and Passage Notes ship, or be closed? Each needs content or review before a flag can move off 0.
5. **Map story tile.** Widen from 25% to 100%, and when?
6. **History Phase 5.** Do you want cross-archive person pages (for example Lucy Mack Smith) and a place lens?
7. **Timeline grid.** Merge `feat/timeline-grid` or keep the legacy Leaflet view and archive the branch?
8. **Redis on prod (B-006, B-022).** Decide whether to run it. It would unblock presence fan-out, the token-lookup cache and the bot budget guard.
9. **Moderation SLA (B-007).** Who owns report triage, and where do alerts go?
10. **Fax geometry incident.** Declare it closed, or re-certify prod? The incident doc still says "not certified".
11. **Witness quote attribution data.** Was the 404-UPDATE rewrite applied to prod?
12. **Dormant spikes.** Revive `bompage-field-cache`, or leave it archived?
13. **Owner-side infra items (B-026).** These are yours to schedule: credential rotation, branch protection, runner isolation, image pinning.
