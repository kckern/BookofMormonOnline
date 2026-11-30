# UX test strategy (webapp): pyramid, fixtures, harness, gates, work packages

**Status:** spec, approved for execution package by package. Nothing here is implemented yet.
**Scope:** the human-facing React app in `frontend/webapp` (Vite, served on `:8201` dev / `:8299` preview). The Next SSR front door (`frontend/next`) already has its own Playwright route tests for crawler HTML and is out of scope except where noted.
**Audience:** a coding agent executing one work package (WP) at a time. Each WP lists files to create, what to mock, and acceptance criteria that are shell commands.

---

## 0. Ground truth this spec is built on (verified 2026-11-29)

Facts a coding agent will trip over if it trusts older docs:

| Topic | Reality | Where |
|---|---|---|
| React | **19.3** + react-router **7** (CLAUDE.md still says 17) | `frontend/webapp/package.json` |
| GraphQL client | **axios, not Apollo.** POST `{query}` (one combined query string, **no `operationName`**, no persisted queries) to same-origin `/graphql` or `/graphql/{lang}`; results cached in **IndexedDB** (`models/Cache.js`); 45 s timeout → `{data:null}` | `frontend/webapp/src/models/BoMOnlineAPI.js:26,75` |
| Vite dev proxy | `/graphql`, `/api`, `/messenger` (ws), `/fax/(render|text|boxes)`, `/{lang}` → **`https://bookofmormon.online` (prod) unless `REACT_APP_LOCAL_BACKEND=true`**. A browser test that is not fully mocked silently reads prod. | `frontend/webapp/vite.config.mjs:38-65` |
| Preview server | `vite preview` on `:8299`, same proxy | `vite.config.mjs:147` |
| Dark mode | `data-theme="dark|light"` on `<html>`; persisted as `preferences.darkMode` in localStorage key `preferences` (JSON); default from `prefers-color-scheme` | `src/views/_Common/Main.js:164`, `src/models/preferenceMigration.js` |
| Language | host-derived (`determineLanguage()`), **localhost is always `en`**; no i18n lib, `label(key)` reads `global.dictionary` loaded by a GraphQL query at startup | `src/models/Utils.js:23` |
| Messenger/socket | `io(baseUrl, {path:'/messenger'})` only when messenger is enabled; it **is enabled on localhost** | `src/models/MessengerController.js:97`, `src/contexts/MessengerContext.js:51` |
| Service worker | `public/sw.js`, registered in `src/index.js:36`; requests through the SW are invisible to `page.route()` → every harness must set `serviceWorkers: "block"` | `scripts/home-audit/README.md` |
| Headless UA | Headless Chromium hitting `:8200` is classified as a bot and gets SSR; always target the Vite app and set a real desktop/iOS UA | `scripts/home-audit/tileharness.mjs:19-26` |
| Overlay a11y | A working shared hook exists (`useModalA11y`: role/aria-modal, focus-in, Tab trap, Esc, focus return) but is used by only 6 components; `Commentary.js`, `PopUp.js`, `Drawer.js`, `HistoryDrawer.js`, `Header.js` notifications, `Theater.js` settings, `SearchPopUp.js`, `MobileMenu.js` do not use it | `src/views/_Common/AppModal/useModalA11y.js` |
| Error boundaries | only `Home/tiles/_ds/TileBoundary.js` (+ one in `MapStoryTile.js`); **no route- or app-level boundary**, no lazy-chunk failure handling except the `index.html` main-bundle guard | `src/views/_Common/Main.js:217` |
| Skip link, aria-live | **no skip link anywhere**; `aria-live` in 5 files only | grep |
| vitest | config = `test:` block in `vite.config.mjs` (jsdom, `globals`, `mockReset`, 15 s); **no setup file**; `@testing-library/user-event` is **v12 (sync API)**; no jest-axe/vitest-axe; axe-core only transitive | `vite.config.mjs:160-181` |
| Existing browser harnesses | `e2e/` (live backend, run via `e2e/run-readonly.sh`, Playwright borrowed from `frontend/next/node_modules` via `NODE_PATH`), `e2e/adversarial/a11y_axe.js`, `e2e/community` (DB writes, triple-guarded), `scripts/home-audit/*` (tileharness: viewports, UA, CLS observer, masks, hit heights), `scripts/history-audit/layout-check.mjs` (CLS + overflow + grid shape) | those paths |
| CI | `ci-build.yml` on GitHub-hosted runner: backend tsc + unit, webapp build + lint + **full vitest (272 files, ~2.5 min)**, Next build. **No DB, no backend, no network to prod allowed.** | `.github/workflows/ci-build.yml` |
| Baseline a11y | axe 6075 → 147 node violations after the 2026-06-13 pass; still open: `duplicate-id` 51 (react-tooltip), `region` 56, `color-contrast` 26, `heading-order` 13 | `docs/audits/2026-06-13-a11y-inventory.md` |

The "Testing & QA" ticket list the owner referenced is not in `docs/reference/product-backlog.md`; this spec treats the list given in the brief as the backlog and maps every ticket to a WP in §9.

---

## 1. The UX test pyramid for this repo

Three layers, one rule each. Cost per test rises ~10× per layer, so the question for any new test is "what is the cheapest layer that can observe the behaviour?"

| Layer | Tool | Runs | Owns | Does NOT own |
|---|---|---|---|---|
| **L1 Component** | vitest + RTL (jsdom), existing suite under `frontend/webapp/src` | every PR, ~3 min | widget semantics and behaviour: roles/names/states, keyboard activation (Enter/Space/arrows), Esc closes + focus returns, focus trap, roving tabindex, `aria-live` announcements, `aria-expanded/current/selected`, form labels + validation messages, loading/empty/error renders of a view given mocked data, StrictMode double-mount safety, unmount-before-resolve safety, socket client lifecycle (mocked `socket.io-client`) | anything that needs layout (CLS, overflow, tap size, contrast, focus *visibility*), real routing between lazy chunks, real CSS |
| **L2 Browser, fixture-backed** | Playwright (`ux/` workspace, §3) against `vite preview` with every network call mocked | every PR, ≤ 7 min; nightly full matrix | axe per route × theme, layout shift, horizontal overflow, tap-target size, contrast in dark mode, keyboard reachability + focus visibility sweep, keyboard journeys across routes (Tab into a card → Enter → popup → Esc → focus back), responsive breakpoints, loading/empty/error states forced through fixture variants, i18n overflow with a pseudo-locale dictionary, element-level visual baselines (advisory), route-loop leak harness, chunk-failure UX, bundle budget | live data correctness, backend behaviour, anything that needs a login token |
| **L2b Browser, live** | the existing `e2e/` suite + `ux --mode live` | nightly on the dev host only | hydration against the real backend (`route-walk`), deep-link init pipeline, GraphQL error-free responses, Lighthouse, fixture freshness | gates on PRs (no backend on the runner) |
| **L3 Manual** | humans, scripts in `docs/reference/` | per release / quarterly | screen-reader pass (NVDA + VoiceOver), heuristic evaluation, usability sessions, "does it feel right" | anything an assertion can state |

**Where a new test goes (decision rules, in order):**
1. Can it be asserted on a rendered component with mocked props/data and no layout? → **L1.** (Esc closes, focus returns, button has a name, empty state text, spinner shows while pending, error banner on reject.)
2. Does it need real CSS, real viewport, real navigation between routes, or a perf/a11y engine? → **L2 fixture.** Only if the data can be fixtured; if the behaviour depends on *live* data shape (e.g. "every person in the DB has an image") it is a backend integration test (`*.int.test.ts`), not a UX test.
3. Does it need the real backend to be meaningful (deep-link ids, GraphQL errors)? → **L2b live**, nightly, never a PR gate.
4. Does it need judgement? → **L3**, with a written protocol and a dated audit in `docs/audits/`.
5. A behaviour already covered at L1 is **not** re-tested at L2 (no "Esc closes popup" Playwright tests); L2 tests the *integration* (focus visibly lands on the right element after real routing).

---

## 2. Fixture strategy: record/replay at the browser edge

### 2.1 Decision
**`page.route()` interception with recorded, committed JSON fixtures**, keyed by a hash of the normalised GraphQL query. Rejected alternatives:

| Option | Why not |
|---|---|
| Stub backend (Express serving the same JSON) | second process, port, startup wait; buys nothing because the SW is blocked and the Next front door is out of scope. Only needed if we ever test the SSR shell + hydration together. |
| MSW in the browser | would require app code to load a worker in test mode; we already must block the real SW. |
| Hand-written fixtures per query | the client sends **combined** query strings assembled per view, no `operationName`; hand-maintaining them is hopeless. Recording from the live dev backend is the only sustainable source. |
| Live backend in CI | no DB/network on the GitHub runner; would also read prod via the Vite proxy. |

### 2.2 Keying and matching
- The client POSTs `{query}` to `/graphql` or `/graphql/{lang}`. Key = `sha1(lang + "|" + normalise(query))`, where `normalise` collapses whitespace and strips `__typename`. The key is stable across runs for the same source; it changes when a view's query changes, which is **intended**: the PR that changes the query re-records.
- **Replay miss policy (fixture mode):** try exact key → try *shape match* (same set of top-level root fields, pick the most recent recording; counts as `warn:fuzzy-fixture` in the report) → otherwise `fulfill` 500 with `{"errors":[{"message":"ux: no fixture for <rootFields>"}]}` **and** record an `infra` failure (exit code 2). Never fall through to the network in fixture mode.
- Catch-all: `page.route('**/*')` aborts any request whose host is not the preview server and whose path is not in the allowlist, so a half-mocked test can never reach `bookofmormon.online` (the preview proxy would otherwise forward it).
- Non-GraphQL assets: images (`*.png|jpg|jpeg|webp|avif|gif`, `/fax/render/*`, CDN media) are fulfilled from one neutral `ux/fixtures/assets/placeholder-1200x800.png`; fonts come from `public/font` (same origin, allowed); third-party scripts (Clicky, Google OAuth, Facebook pixel, Kakao, Naver) are aborted. Reason: layout-shift measurements must test that the app *reserves* image space, not whether the CDN was fast.
- WebSocket: `page.routeWebSocket('**/messenger/**', ws => ws.close())` so the messenger falls into its disconnected state deterministically. Socket behaviour itself is tested at L1 with a mocked `socket.io-client`.
- IndexedDB cache: a fresh Playwright context has none, so every route load issues its queries. Tests that need the "warm" path call `ux.warm(route)` (load twice).

### 2.3 File layout
```
ux/fixtures/
  README.md                       privacy rules + how to re-record (short)
  assets/placeholder-1200x800.png
  sets/
    core.json                     startup queries every route needs (dictionary, menu, user=null)
    read-1-nephi-1.json           one file per route id (see routes table), recorded
    history-hub.json
    ...
  synthetic/
    community-feed.json           HAND-WRITTEN: anything that would contain user content
    notifications.json
    study-guest.json
  variants/
    empty.json                    per-root-field overrides: {"rootField": <empty shape>}
    error.json                    {"rootField": {"errors":[...]}}
    slow.json                     {"delayMs": 2500, "rootFields": [...]} used by the loading-state check
  pseudo-locale/dictionary.json   every label value wrapped: "[" + s.repeat-ish + "]" for the i18n overflow sweep
```
Fixture file schema:
```json
{ "meta": { "recordedAt": "2026-12-01T10:12:00Z", "base": "http://localhost:8201", "lang": "en", "routeId": "history-hub", "appSha": "ecf8cec3" },
  "entries": [ { "key": "sha1…", "rootFields": ["history","dictionary"], "query": "<normalised, for diffing>", "status": 200, "body": { "data": {} } } ] }
```

### 2.4 Recording and refreshing
- `npm run ux:record -- --routes history-hub,read-1-nephi-1` on the **dev host** (or any machine with the backend reachable): opens each route in live mode, intercepts, writes `sets/<routeId>.json` after passing the **scrubber**.
- The recorder writes **one file per route**, replacing it wholesale; `git diff --stat ux/fixtures` is the review surface. Fixtures are plain pretty-printed JSON so diffs are readable.
- Freshness: the nightly dev-host job runs `ux:record --dry-run`, which records to a temp dir and reports `fixture-drift` (new keys, missing keys, body diff size) in the nightly report. It never auto-commits. A PR that changes a view's query must re-record; the `infra` exit code in CI tells the author which route.
- Budget: a set ≤ 400 KB, `ux/fixtures/` ≤ 12 MB total (checked by `ux:lint`). Large list queries get `--truncate 40` (first 40 items kept; the recorder trims arrays over the limit at depth ≤ 2 and notes it in `meta.truncated`).

### 2.5 Privacy rules (public repo; see memory rule "open-source redaction")
Enforced by `ux/lib/scrub.mjs`, run by the recorder and by `ux:lint` in CI:
1. **Denylist of root fields** that may contain user content: `homefeed, feed, channel*, message*, notification*, user, users, profile, member*, leaderboard, group*, botlist, readstate, progress, studyhall, dm*`. The recorder **refuses** to write them (`error: denylisted root field X on route Y; use synthetic/`). Those routes consume `synthetic/*.json`, hand-written with obviously fake names (`"Test Reader A"`), and the Community/User routes are tested only as guest.
2. **Pattern scrub** on everything else: email addresses, bearer/JWT-looking strings, IPv4/IPv6, `user_id`/`userId`/`nickname`/`avatar` keys → replaced with `"[redacted]"`; if a scrub fires on an allowlisted set the recorder exits 3 and prints the JSON path so the human decides (usually: the field belongs on the denylist).
3. Scripture text, commentary, people/places/history content is editorial/public domain and may be committed.
4. Screenshots/traces/videos live under `ux/report/` which is gitignored; visual baselines (`ux/__screenshots__/`) are committed but only of routes whose fixture set contains no `synthetic/` data (lint enforces).
5. Recording never uses a token. Logged-in UX is L1 territory (mock the auth context) until a `synthetic` auth fixture is designed (out of scope here).

### 2.6 CI vs dev host
| | GitHub runner (PR) | Dev host (nightly) |
|---|---|---|
| App | `vite build` once (already done by `ci-build.yml`), then `vite preview --port 8299` | same build, **or** `--mode live` against `:8201` |
| Network | all mocked; catch-all abort | fixture mode for gates; live mode for route-walk/Lighthouse/drift |
| Browser | chromium only, `npx playwright install --with-deps chromium`, cached on playwright version | chromium from `ux/node_modules` |
| Matrix | `desktop-light`, `phone-light`, `phone-dark` | full (§3.3) |
| Time budget | ≤ 7 min for the `ux` step | unbounded (≤ 45 min target) |

---

## 3. The shared UX harness (`ux/`)

### 3.1 Why a new top-level workspace
`e2e/` borrows Playwright from `frontend/next/node_modules` through `NODE_PATH` and targets the live backend. The fixture-backed suite needs its own pinned `@playwright/test` + `@axe-core/playwright`, runs on the runner, and must not inherit live-backend assumptions. Same split as the backend's `test:unit` vs `test:int` (`docs/reference/backend-tests.md`): **`ux/` = hermetic, CI; `e2e/` = live, dev host.** `scripts/home-audit` and `scripts/history-audit` remain as audit tooling; their reusable parts (viewports, UA, CLS observer, masks, hit heights, grid-shape assertion) are ported into `ux/lib` and the scripts are left untouched until WP4 replaces `layout-check.mjs` with a routes-table entry.

### 3.2 Module layout
```
ux/
  package.json                    "@playwright/test", "@axe-core/playwright", "pngjs" (pinned exact)
  playwright.config.ts            projects = viewport×theme matrix; webServer = vite preview (CI) or none (BASE given)
  routes.ts                       THE routes table (3.4)
  matrix.ts                       viewports, themes, UA strings, project list (3.3)
  lib/
    harness.ts                    openRoute(page, route, opts) → ready, CLS observer, errors, masks
    network.ts                    installFixtures(context, sets, variants) · recordFixtures() · catch-all abort · routeWebSocket
    scrub.mjs                     privacy scrubber (shared by recorder and lint)
    observers.ts                  init scripts: layout-shift, longtask, focus trace (window.__ux)
    axe.ts                        runAxe(page, {tags, exclude}) → normalised violations
    keyboard.ts                   tabSweep(page) → stops[], unreachable[], invisibleFocus[]
    geometry.ts                   overflow(page), tapTargets(page, min), gridShape(page)
    states.ts                     forceState(route, 'loading'|'empty'|'error') → variant overrides
    baseline.ts                   loadBaseline(check) / compare(current, baseline, policy) / write
    report.ts                     collect results → ux/report/ux-report.json + report.md + $GITHUB_STEP_SUMMARY
  checks/                         one spec per check; each iterates routes.ts (filtered by --routes/--check)
    axe.spec.ts
    layout.spec.ts                CLS + overflow + tap targets + grid shape
    keyboard.spec.ts              reachability + focus visibility sweep
    journeys/                     hand-written keyboard journeys (open popup → Esc → focus returns), one file per view
    states.spec.ts                loading/empty/error per route via variants
    i18n.spec.ts                  pseudo-locale overflow/clipping
    visual.spec.ts                element-level screenshots, advisory
    lifecycle.spec.ts             route-loop leak + chunk failure UX (nightly tag)
  baselines/
    axe.json                      {routeId: {ruleId: nodeCount}} (gate: non-increasing)
    tap-targets.json              {routeId: {project: count}}
    keyboard.json                 {routeId: {unreachable: n, invisibleFocus: n}}
    cls.json                      per route×project allowance overrides (default 0.10)
    bundle.json                   {chunk: bytesGzip}
  __screenshots__/linux/          visual baselines (committed, advisory)
  bin/
    ux.mjs                        the ONE runner: parses flags, spawns playwright, maps exit codes, writes report
    record.mjs                    fixture recorder (dev host)
    lint.mjs                      fixture size/privacy/states-coverage lint (pure node, no browser)
    bundle-budget.mjs             reads frontend/webapp/build/.vite/manifest.json vs baselines/bundle.json
  quarantine.json                 [{check, routeId, project, reason, expires}] — expired entries fail lint
  report/                         gitignored output
```
Root `package.json` does not exist (toolchain was moved to `_deprecated/`); `ux/` is self-contained, invoked as `cd ux && npm run ux -- …`. Add `ux/report/`, `ux/test-results/` to `.gitignore`.

### 3.3 Viewport / theme / UA matrix (`matrix.ts`)
Ported verbatim from `tileharness.mjs` so numbers match prior audits.

| Project | Viewport | `isMobile/hasTouch` | UA | `colorScheme` + `data-theme` | PR | Nightly |
|---|---|---|---|---|---|---|
| `desktop-light` | 1440×900 | no | Chrome 141 Linux | light | yes | yes |
| `phone-light` | 390×844 | yes | iOS 18 Safari | light | yes | yes |
| `phone-dark` | 390×844 | yes | iOS 18 Safari | dark | yes | yes |
| `desktop-dark` | 1440×900 | no | Chrome 141 | dark | | yes |
| `tablet-light` | 820×1180 | yes | iPadOS 18 | light | | yes |
| `desktop-reduced-motion` | 1440×900 | no | Chrome | light, `reducedMotion: reduce` | | yes |

Conventions every project applies (in `harness.ts`):
- `serviceWorkers: "block"`; `deviceScaleFactor: 1` (2 only for visual check, which sets it itself).
- Theme: `context.addInitScript` sets `localStorage.preferences = JSON.stringify({...existing, darkMode})` **and** the context `colorScheme`, so both the migration default and the persisted preference agree. The ready check asserts `document.documentElement.dataset.theme === project.theme`.
- `locale: "en-US"`, `timezoneId: "America/Denver"` (the product's scheduling TZ), fixed `Date` via `page.clock.install({ time: '2026-12-01T15:00:00-07:00' })` for routes marked `clock: true` (Home, Reading plan calendars).
- Animations: `page.emulateMedia({ reducedMotion: 'reduce' })` only in the visual check; CLS/keyboard checks run with real motion so they catch animation-driven shifts.

### 3.4 Routes table (`routes.ts`)
One entry per **route id**; the id names the fixture set and the baseline rows. Initial table (expand in WP1; `ready` selectors must be verified against the DOM, several are inferred from existing harnesses):

| id | path | ready | fixtures | budgets / flags |
|---|---|---|---|---|
| `frontdoor` | `/` | `main [data-view]` or first `.tile` | core + synthetic/community-feed | `cls: 0.10`, `clock` |
| `home-feed` | `/home` | `.tile:not(.skeleton)` | core + synthetic/community-feed | `cls: 0.15` (infinite feed; ratchet to 0.10), `clock`, `mask: [.tile-community, .communityMessage, .communityMsgUser]` |
| `read-1-nephi-1` | `/read/1-nephi-1` | `.verse` (verify) | core + recorded | default |
| `page-1-nephi-1` | `/1-nephi-1` (Page catch-all) | `.textContent .verse` (verify) | core + recorded | default; keyboard journey target (commentary popup) |
| `commentary` | `/commentary/1007619201` | popup root | core + recorded | journey: Esc → focus back to bubble |
| `theater` | `/theater` | `.theater` (verify) | core + recorded | `media: stub` (audio/video `src` fulfilled with 1-second silent files) |
| `contents` | `/contents` | `.contents ul` | core + recorded | |
| `people`, `person-nephi1` | `/people`, `/people/nephi1` | `.IdBadge`, `.person` (verify) | core + recorded | tap targets, filters |
| `places`, `place-jerusalem-1` | `/places`, `/place/jerusalem-1` | | core + recorded | |
| `map` | `/maps` | `.leaflet-container` or `.ol-viewport` | core + recorded | `cls: skip` (map tiles), tiles aborted → placeholder |
| `timeline` | `/timeline` | `.leaflet-container` (legacy Leaflet view) | core + recorded | `cls: 0.15` |
| `matters-*` | `/matters`, `/matters/narrative` | | core + recorded | |
| `search-faith` | `/search/faith` | results list | core + recorded + variants(empty for `/search/zzzz`) | states: empty |
| `study-faith` | `/study/faith` | | core + synthetic/study-guest | guest only |
| `history-*` (8) | the `PAGES` list in `scripts/history-audit/layout-check.mjs` | as there | core + recorded | `cls: 0.10`, `gridShape: true`, journey: card → doc view → Next |
| `fax`, `fax-page` | `/fax`, `/fax/<version>/<page>` | | core + recorded, `/fax/render` → placeholder | |
| `analysis`, `chiasmus` | `/analysis`, `/analysis/...` | | core + recorded | keyboard: arrow keys |
| `about`, `contact` | | | core | states: form labels (L1 covers), axe |
| `user-guest` | `/user` → `/home/user` | `#username` | core | login form labels |
| `notfound-commentary` | `/commentary/999999999` | not-found UI | core + variants(error) | states: error |

Entry shape:
```ts
export interface UxRoute {
  id: string; path: string; ready: string | ((page) => Promise<void>);
  fixtures: string[];                       // set names, in override order
  budgets?: { cls?: number | 'skip'; axeExtra?: string[] /* rules to ignore here with reason in comment */ };
  flags?: { clock?: boolean; mask?: string[]; gridShape?: boolean; media?: 'stub'; projects?: ProjectId[]; states?: ('loading'|'empty'|'error')[] | 'none'; statesReason?: string };
  tags?: ('pr'|'nightly')[];                // default ['pr','nightly']
}
```
`ux:lint` fails if a route has neither `flags.states` nor `statesReason`, so the "loading/empty/error inventory" ticket is a table column, not a document.

### 3.5 Runner, report, exit codes
```
cd ux && npm run ux -- [--check axe,layout,keyboard,states,i18n,visual,lifecycle]
                       [--routes id,id | --tag pr|nightly] [--project desktop-light,…]
                       [--mode fixture|live] [--base URL] [--update-baseline] [--grep …]
npm run ux:record  -- --routes … [--dry-run] [--truncate 40]
npm run ux:lint                      # fixtures size/privacy, routes states column, quarantine expiry, baseline schema
npm run ux:bundle                    # bundle budget vs baselines/bundle.json (needs frontend/webapp/build)
```
`bin/ux.mjs` sets `UX_*` env, runs `playwright test` with the project filter, then `report.ts` folds `test-results/*.json` (Playwright JSON reporter) + per-check attachments into:

```json
{ "run": { "sha": "…", "startedAt": "…", "mode": "fixture", "base": "http://localhost:8299", "projects": ["desktop-light"], "checks": ["axe"] },
  "results": [ { "check": "axe", "routeId": "history-hub", "project": "phone-dark", "status": "pass|fail|warn|skip|infra",
                 "metrics": { "serious": 0, "moderate": 2 }, "details": [ { "rule": "color-contrast", "nodes": 2, "sample": "<a class=…>" } ],
                 "baseline": { "serious": 0 }, "artifacts": ["report/axe/history-hub.phone-dark.json"] } ],
  "summary": { "pass": 112, "fail": 0, "warn": 4, "skip": 2, "infra": 0, "quarantined": 1 } }
```
`report.md` is the same table for humans and is appended to `$GITHUB_STEP_SUMMARY` when present (the workflow token is `contents: read`, so no PR comments).

| Exit | Meaning | Who acts |
|---|---|---|
| 0 | all gates pass (warns allowed) | — |
| 1 | a gate failed (regression vs threshold/baseline) | PR author fixes or, with reviewer approval, ratchets the baseline via `--update-baseline` in the same PR |
| 2 | infra: fixture miss, unmocked request, preview not reachable, ready selector timeout on **every** project | author re-records / fixes harness; never ratchet |
| 3 | lint: privacy scrub hit, fixture too large, expired quarantine, routes table incomplete | author |

Playwright `retries: 1` only for `infra`-classified failures (`ready` timeout), never for gate failures; a gate failure that passes on retry is still reported as `fail` (flake-hiding is how pixel suites die).

---

## 4. Gates vs advisory, with thresholds and ratchets

A **gate** fails the PR. An **advisory** appears as `warn` in the report and in the nightly summary. A **ratchet** is a committed baseline that may only go down (or stay) without an explicit `--update-baseline` in the PR diff.

| Quality | Measurement | PR status | Threshold | Ratchet file |
|---|---|---|---|---|
| a11y violations | axe-core, tags `wcag2a, wcag2aa, wcag21aa`, per route×project, after `ready` + 1 s settle, also with the route's primary overlay open where a journey exists | **gate** | `critical`+`serious` nodes per route ≤ baseline (start = today's count, target 0); `moderate`/`minor` and `best-practice` advisory | `baselines/axe.json` |
| Known-noisy rules | `duplicate-id` (react-tooltip), `region` | advisory until the component fix lands; listed in `axeExtra` with a comment, not globally disabled | | |
| Layout shift | sum of `layout-shift` entries without `hadRecentInput` from commit to `ready`+3 s (tileharness observer) | **gate** | ≤ `budgets.cls` (default **0.10**); `home-feed`/`timeline` start at 0.15 and ratchet down | `baselines/cls.json` |
| Horizontal overflow | `scrollWidth − innerWidth` on phone/tablet | **gate** | ≤ 1 px, no baseline | — |
| Tap targets | phone/tablet: every visible `a, button, [role=button], input, [tabindex]` gets bounding box + hit-scan (tileharness `hitHeights`) | **gate** at WCAG 2.5.8 minimum (24×24 effective, with the spacing exception), **advisory** at 44 px | count of <24 px targets ≤ baseline; <44 px reported | `baselines/tap-targets.json` |
| Contrast | axe `color-contrast` (both themes) + the supplemental sampler from `sweep-states.mjs` for text over gradients/images (axe skips those) | axe part is in the a11y gate; supplemental **advisory** | ratio ≥ 4.5 body / 3.0 large | via axe baseline |
| Keyboard reachability | Tab sweep from `body` until focus cycles; compare stops to visible interactive elements | **gate** on `unreachable` ≤ baseline; positive `tabindex` = fail outright | | `baselines/keyboard.json` |
| Focus visibility | for each stop: computed `outline-style/width/color`, `box-shadow`, `border` differ from unfocused, or a `:focus-visible` rule matches | **advisory** for 2 WPs, then gate at ≤ baseline | | `baselines/keyboard.json` |
| Keyboard journeys | hand-written specs (open → interact → Esc → focus returns to trigger) | **gate** (they are deterministic) | pass/fail | — |
| Overlay semantics | L1 vitest (role, aria-modal, trap, Esc, return) | **gate** (vitest already runs on PR) | pass/fail | — |
| State coverage | lint: routes table `states` column; browser: forced `loading` shows a skeleton/spinner within 300 ms and no blank `main`; `empty` shows text (not nothing); `error` shows a retry/notice and no uncaught `pageerror` | **gate** | pass/fail per route×state | — |
| i18n overflow | pseudo-locale dictionary (labels ×1.4 wrapped in brackets): clipped text (`scrollWidth > clientWidth` with `overflow:hidden`) and overflow | **advisory** | count per route | report only |
| Visual regression | element-level screenshots of stable chrome (header, bottom nav, filter panel, a tile, a history card, the commentary popup) at DSF 1, animations off, fonts local | **advisory**, nightly only | `maxDiffPixelRatio: 0.02` | `__screenshots__/linux/` |
| Lifecycle leaks | A↔B route loop ×20; `performance.memory`/CDP `HeapProfiler` used-heap delta, `getEventListeners(window)` count, pending timers via a patched `setInterval` | **advisory**, nightly | heap growth > 20 % or listener growth > 0 after GC → warn | report only |
| Chunk failure | abort one lazy chunk; assert a visible recovery UI (not a white screen) and no infinite reload | **gate once WP7 lands the boundary**, advisory before | pass/fail | — |
| Performance (Lighthouse) | dev host, live mode, mobile preset, 3 runs median | **advisory** | perf ≥ 70, a11y ≥ 95, TBT, LCP reported | `report/lighthouse/` |
| Bundle size | `vite build` manifest, gzip bytes of `main` + per lazy chunk | **gate** | main ≤ baseline + 5 %, any chunk ≤ baseline + 15 % or new chunk > 150 KB gz → fail | `baselines/bundle.json` |
| Console/page errors | `pageerror`, `console.error`, HTTP ≥ 400 on allowed origins | **gate** | 0 `pageerror`; `console.error` ≤ baseline | `baselines/console.json` |

Ratchet policy: `--update-baseline` rewrites the file; the PR diff shows the number moving. Reviewer rule: a baseline may go **up** only with a one-line justification in the PR description and a quarantine entry with an `expires` date (≤ 30 days). `ux:lint` fails on expired quarantine entries, which forces the conversation.

---

## 5. Component-level UX tests to add to the vitest suite (highest value first)

These are L1 and reuse the existing conventions (jsdom, RTL, per-file `import "@testing-library/jest-dom"`). Shared helpers to create once: `frontend/webapp/src/test-utils/a11y.js` exporting `expectDialogA11y(dialogEl, {triggerEl})` (role, aria-modal, labelled, focus inside, Tab/Shift+Tab trapped, Esc → closed and `trigger` has focus), `renderStrict(ui)` (wraps in `React.StrictMode` + MemoryRouter), `deferred()` (controllable promise for loading/error states), `mockSocketIo()` (vi.mock of `socket.io-client` returning an EventEmitter with `connect/disconnect/emit/on/off` spies).

Many of these will be **red on first run** because the component lacks the behaviour. Policy: write the test, then apply the smallest fix (in almost every case: adopt `useModalA11y` with the right `dialogRef`/`onClose`); if the fix is larger than ~30 lines, commit the test as `test.todo` with the reason and open a WP-sized ticket.

| # | Component (file under `frontend/webapp/src/views/`) | Assert |
|---|---|---|
| 1 | `_Common/Commentary.js` (commentary popup) | dialog role + name = commentary title; focus moves to close button or heading; Tab trapped; Esc closes and returns focus to the margin bubble that opened it; URL popped (`/commentary/:id` → previous) |
| 2 | `_Common/PopUp.js` (entity popup mounted in `Main.js`) | same `expectDialogA11y`; `keyCode 27` handler replaced by `key === 'Escape'`; drag handle (`DraggableWindow`) is not a tab stop unless it is a real button |
| 3 | `_Common/Drawer.js` + `HistoryDrawer.js` (Place/Person/Matter/commentary drawers) | role dialog, `aria-label` from entity; Esc closes; focus trapped while open; focus returns; background `aria-hidden`/`inert` while open (or trap is proven sufficient) |
| 4 | `_Common/Header.js` notifications panel | `aria-modal` or `role="dialog"` only if it really is modal — otherwise make it a `menu`/region with `aria-expanded` on the bell; Esc closes + focus to bell; bell has a name and a live unread count (`aria-live="polite"` on the count) |
| 5 | `Theater/Theater.js` settings panel + transport | settings panel: `aria-expanded`, Esc, focus return; play/pause/next/prev buttons have names reflecting state (`aria-pressed` or label swap); keyboard Space toggles play without scrolling the page |
| 6 | `_Common/SearchPopUp.js` (Map search) | `role="search"` landmark, input labelled, results `role="listbox"`/`option` with arrow-key navigation + `aria-activedescendant`, Enter selects, Esc closes + focus returns |
| 7 | `_Common/MobileMenu.js`, `BottomNav.js` | `nav` landmark with `aria-label`; current item `aria-current="page"`; every item is a link/button with a name; menu open/close announces via `aria-expanded` |
| 8 | `Facsimiles/FaxVerseModal.jsx`, `FacsimilePageViewerMobile.js` | `expectDialogA11y`; viewer page controls keyboard-operable (arrows change page, announced via existing `aria-live`) |
| 9 | Home tiles (`Home/tiles/*`) card buttons | each tile's primary CTA is a `button`/`a` reachable by Tab, Enter/Space activates (fires the same handler as click); whole-tile click areas do not create nested interactives (axe `nested-interactive` regression) |
| 10 | `History/*` source cards + doc view (`.historySourceCard`, `.hx-doccontext`) | card is a button with a name; Enter opens doc view; crumb is a `nav aria-label="Breadcrumb"`; "Next" is a button/link; Esc closes doc view back to card with focus |
| 11 | Skip link (new, `_Common/Main.js`) | first tab stop is "Skip to content" → focus lands on `<main>` (`tabIndex=-1`); hidden until focused |
| 12 | Route change announcement (new, `_Common/Main.js`) | on route change the document `title` updates and an `aria-live="polite"` region announces the view name once |
| 13 | Forms: `User/Login` (`#username`/`#password`), `Contact`, `User/Preferences.js`, `User/ImageChanger.js`, reading-plan creation | every control has a programmatic label; error text linked via `aria-describedby`; submit disabled/announced while pending; dark-mode toggle is a `switch` with `aria-checked` |
| 14 | Loading/empty/error for the list views: `People`, `Places`, `Matters`, `Search`, `Contents`, `History` hub, `Home` sampler | with `deferred()`: pending → skeleton/spinner present and `main` not empty; resolve `[]` → explicit empty copy (not blank); reject → error notice with retry button that re-invokes the fetch; no `act`/state-update-on-unmounted warnings when unmounted before resolve (console spy) |
| 15 | Route-level error boundary + chunk failure (new, `_Common/Main.js`) | a throwing route renders a recovery UI with a "Reload" button; a rejected `lazy()` import renders the same UI once and does not loop |
| 16 | StrictMode pass | `renderStrict` of each view's controller provider + shell (Read, Page, Theater, Home, History, People, Places, Search, Timeline, Map) mounts twice without duplicate subscriptions (socket `on` called once per event), without duplicate fetches (axios mock call count), and cleans up on unmount |
| 17 | Socket lifecycle (`models/MessengerController.js`, `contexts/MessengerContext.js`) with `mockSocketIo()` | connects once per provider mount; `disconnect` on unmount; reconnect re-joins rooms; handlers removed on unmount (listener count returns to 0); study layer shows "Guest" when the handshake fails |
| 18 | Async-fetch safety (`BoMOnlineAPI.js` callers) | timeout path (`{data:null}`) produces an error state, not a crash; a response arriving after route change is ignored (stale-request guard) |

---

## 6. Work packages (ordered; each ≤ 1–3 agent-days)

Dependencies: **WP1 → WP2 → (WP3, WP4, WP5, WP8 in any order) → WP9, WP10, WP11**; WP6/WP7 depend only on the existing vitest suite and can run in parallel with WP1–WP2. WP12 is docs only.

### WP1 — `ux/` workspace, harness core, routes table, runner, CI step (2–3 days)
**Create:** `ux/package.json`, `ux/playwright.config.ts`, `ux/matrix.ts`, `ux/routes.ts` (all rows in §3.4 with **verified** `ready` selectors), `ux/lib/{harness,observers,report,baseline}.ts`, `ux/bin/ux.mjs`, `ux/bin/lint.mjs` (routes/quarantine parts only), `ux/quarantine.json` (empty array), `ux/checks/smoke.spec.ts` (every route reaches `ready`, 0 `pageerror`, theme attribute matches project), `.gitignore` additions, `ux/README.md` (≤ 60 lines: commands + exit codes).
**Mock:** nothing yet — WP1 runs in `--mode live` on the dev host against `:8201` with `serviceWorkers: block`, UA + viewport matrix. In CI the step is added but gated behind `if: false` until WP2.
**Acceptance:**
```
cd ux && npm ci && npx playwright install chromium
npm run ux -- --check smoke --mode live --base http://localhost:8201 --project desktop-light,phone-dark   # exit 0, report/ux-report.json has ≥ 25 pass rows
npm run ux:lint                                                                                          # exit 0
node -e "const r=require('./report/ux-report.json'); process.exit(r.summary.infra===0?0:1)"
```

### WP2 — Fixture record/replay + privacy scrub + synthetic sets + CI enablement (2–3 days)
**Create:** `ux/lib/network.ts`, `ux/lib/scrub.mjs`, `ux/bin/record.mjs`, `ux/fixtures/{README.md,assets/placeholder-1200x800.png,sets/*.json (recorded for every route),synthetic/{community-feed,notifications,study-guest}.json,variants/{empty,error,slow}.json}`, extend `bin/lint.mjs` (size, scrub, synthetic-only routes), enable the CI step in `.github/workflows/ci-build.yml` (after "Build frontend": `cd ux && npm ci && npx playwright install --with-deps chromium && npm run ux -- --tag pr --mode fixture`; cache `~/.cache/ms-playwright` keyed on the `@playwright/test` version; upload `ux/report` as an artifact on failure).
**Mock:** everything (§2.2): GraphQL by key, images → placeholder, third parties aborted, `/messenger` WS closed, catch-all abort.
**Acceptance:**
```
cd ux && npm run ux:record -- --routes all --truncate 40          # dev host; exit 0; no file under fixtures/sets contains an '@' email or 'eyJ' token (lint proves it)
npm run ux:lint                                                   # exit 0; prints total fixture bytes ≤ 12 MB
cd ../frontend/webapp && npm run build && (npx vite preview --port 8299 &) && cd ../ux && npm run ux -- --check smoke --tag pr --mode fixture   # exit 0 with the network cable metaphorically unplugged: run with `UX_ASSERT_NO_EGRESS=1` which makes any non-localhost request an infra failure
git grep -n "bookofmormon.online" ux/fixtures | wc -l             # 0 outside meta.base
```
CI: the `ux` step passes on a PR that touches only `ux/`.

### WP3 — axe gate with non-increasing baseline (1–2 days)
**Create:** `ux/lib/axe.ts`, `ux/checks/axe.spec.ts`, `ux/baselines/axe.json` (seeded by `--update-baseline`), per-route `axeExtra` comments for `duplicate-id`/`region`. Port the aggregation from `e2e/adversarial/a11y_axe.js` (by rule, samples ≤ 12) into the report. Also run axe **with the primary overlay open** for routes that define a journey in WP5 (hook left in place, used later).
**Acceptance:**
```
cd ux && npm run ux -- --check axe --tag pr --update-baseline && git diff --stat ux/baselines/axe.json   # seeds
npm run ux -- --check axe --tag pr                                 # exit 0
# regression proof: temporarily add  <img src=x>  to frontend/webapp/src/views/_Common/Header.js, rebuild, rerun → exit 1 with rule image-alt on every route; revert
```

### WP4 — Layout shift + overflow + tap targets + grid shape, generalised from `layout-check.mjs` (1–2 days)
**Create:** `ux/lib/geometry.ts`, `ux/checks/layout.spec.ts`, `ux/baselines/{cls,tap-targets}.json`. Port the History `PAGES` + `gridShape` assertion and the document-view walk (crumb, Next, gold rule) into `ux/checks/journeys/history.spec.ts`. Mark `scripts/history-audit/layout-check.mjs` as superseded in its README (do not delete; the spec it cites references it).
**Acceptance:**
```
cd ux && npm run ux -- --check layout --tag pr        # exit 0; report shows cls per route×project and tapTargets{lt24, lt44}
# regression proof: set `.hx-grid img { width:auto; height:auto }` (removes reserved space) → exit 1 on history-* phone; revert
node scripts/history-audit/layout-check.mjs            # still exits 0 (kept until the spec that cites it is updated)
```

### WP5 — Keyboard reachability/focus-visibility sweep + keyboard journeys (2–3 days)
**Create:** `ux/lib/keyboard.ts`, `ux/checks/keyboard.spec.ts`, `ux/baselines/keyboard.json`, `ux/checks/journeys/{page-commentary,home-tile,people-filter,search,theater,history}.spec.ts`. Journeys: Tab to the first margin bubble on `page-1-nephi-1` → Enter → popup has focus → Esc → focus is back on the bubble; Home: Tab to a tile CTA → Enter → route changes → Back → focus restored or at `main`; People: open filter panel with keyboard, toggle a filter, Esc; Search: type, arrow to a result, Enter; Theater: Space toggles play; History: card → doc view → Next → Esc.
**Acceptance:**
```
cd ux && npm run ux -- --check keyboard --tag pr --update-baseline   # seeds unreachable/invisibleFocus counts
npm run ux -- --check keyboard,journeys --tag pr                     # exit 0; journeys all pass (if a journey fails because the app lacks the behaviour, it is listed in quarantine.json with expires ≤ 30 days and a WP6 reference)
```

### WP6 — vitest UX pack A: overlays and navigation semantics (2–3 days; parallel with WP1–2)
**Create:** `frontend/webapp/src/test-utils/a11y.js` (`expectDialogA11y`, `renderStrict`, `deferred`, `mockSocketIo`), tests `views/_Common/__tests__/{Commentary.a11y,PopUp.a11y,Drawer.a11y,HistoryDrawer.a11y,HeaderNotifications.a11y,SearchPopUp.a11y,MobileMenu.a11y,SkipLink}.test.js`, `views/Theater/__tests__/Theater.a11y.test.js`, `views/Facsimiles/__tests__/FacsimilePageViewerMobile.a11y.test.js`, `views/Home/tiles/__tests__/TileKeyboard.test.js`, `views/History/__tests__/SourceCard.keyboard.test.js` (rows 1–12 of §5). Minimal fixes: adopt `useModalA11y` (pass `dialogRef` for the non-SweetAlert popups), add the skip link + route announcer to `Main.js`.
**Mock:** axios (`vi.mock('axios')`), router via `MemoryRouter`, `global.dictionary` stub.
**Acceptance:**
```
cd frontend/webapp && npx vitest run src/views/_Common/__tests__ src/views/Theater src/views/Facsimiles src/views/Home/tiles src/views/History --reporter=dot   # exit 0, 0 todo except those listed in the PR description
npx vitest run                                 # full suite still green, runtime ≤ 3.5 min on the runner
npm run lint                                   # 0 errors
```

### WP7 — vitest UX pack B: states, forms, error boundary, chunk failure, StrictMode, socket, async safety (2–3 days)
**Create:** tests for §5 rows 13–18 under the respective `__tests__` dirs; new `views/_Common/RouteErrorBoundary.js` (+ test) wrapped around `<Suspense>` in `Main.js`, with a `vite:preloadError` handler that reloads once (guarded by a sessionStorage flag) and otherwise shows the boundary UI.
**Mock:** `deferred()` axios; `socket.io-client` via `mockSocketIo`; `React.lazy(() => Promise.reject(...))` for chunk failure; `console.error` spy asserting no "state update on an unmounted component"/act warnings.
**Acceptance:**
```
cd frontend/webapp && npx vitest run --reporter=dot      # green
grep -rn "RouteErrorBoundary" src/views/_Common/Main.js  # wired
cd ../ux && npm run ux -- --check states --routes notfound-commentary --mode fixture   # (after WP8) the forced chunk-failure route shows the boundary copy
```

### WP8 — State coverage + dark-mode contrast sweep in the browser (1–2 days)
**Create:** `ux/lib/states.ts`, `ux/checks/states.spec.ts` (for every route with `states`, apply `variants/slow|empty|error` to its root fields; assert skeleton within 300 ms / empty copy / error notice + 0 `pageerror`), `ux/checks/contrast.spec.ts` (port of the `sweep-states.mjs` sampler for text over gradients/images, advisory), fill the `states` column for all routes (lint enforces).
**Acceptance:**
```
cd ux && npm run ux:lint                                   # every route has states or statesReason
npm run ux -- --check states --tag pr                      # exit 0
npm run ux -- --check contrast --project phone-dark,desktop-dark   # exit 0 (advisory rows only), report lists lowContrast per route
```

### WP9 — i18n pseudo-locale overflow + visual baselines (advisory) (1–2 days)
**Create:** `ux/fixtures/pseudo-locale/dictionary.json` (generated by `bin/record.mjs --pseudo` from the recorded dictionary), `ux/checks/i18n.spec.ts`, `ux/checks/visual.spec.ts` (≤ 25 element shots: header light/dark, bottom nav phone, filter panel, one tile per family, history card, commentary popup, login form), `ux/__screenshots__/linux/*`. Visual runs only when `UX_PLATFORM=linux` (the runner image) to avoid font drift from the dev host; `maxDiffPixelRatio: 0.02`; `animations: 'disabled'`; `caret: 'hide'`.
**Acceptance:**
```
cd ux && npm run ux -- --check i18n --tag nightly           # exit 0; report has clipped-text counts per route
npm run ux -- --check visual --update-baseline && npm run ux -- --check visual   # second run exit 0 (self-consistent)
```

### WP10 — Lifecycle: route-loop leak harness + chunk-failure UX in the browser (1–2 days, nightly)
**Create:** `ux/checks/lifecycle.spec.ts` (`tags: ['nightly']`): loops `read-1-nephi-1 ↔ people` ×20, forces GC via CDP `HeapProfiler.collectGarbage`, measures used heap, `window` listener count (CDP `DOMDebugger.getEventListeners`), live intervals (init script wraps `setInterval/clearInterval`); aborts `**/assets/History-*.js` and asserts the WP7 boundary copy appears once.
**Acceptance:**
```
cd ux && npm run ux -- --check lifecycle --tag nightly --project desktop-light   # exit 0; report rows carry heapDeltaPct, listenersDelta, intervalsLive
```

### WP11 — Performance: bundle budget gate (CI) + Lighthouse (nightly) + nightly orchestration on the dev host (1–2 days)
**Create:** `ux/bin/bundle-budget.mjs` + `ux/baselines/bundle.json` (requires `build.manifest: true` in `frontend/webapp/vite.config.mjs`), `ux/bin/lighthouse.mjs` (uses `lighthouse` npm in `ux/`, mobile preset, 3 runs, median; routes tagged `perf`), `scripts/ux-nightly.sh` (dev host: `ux --tag nightly --mode fixture` on all projects, then `--mode live` smoke + `e2e/run-readonly.sh`, then `ux:record --dry-run` for fixture drift, then Lighthouse; writes `docs/audits/ux-nightly/<date>.md`-style summary to a **gitignored** `ux/report/nightly/`), a systemd user timer `bom-ux-nightly.timer` (03:30 Denver; documented in `docs/reference/ux-harness.md`, not committed as a unit file). CI: add `npm run ux:bundle` after the webapp build.
**Acceptance:**
```
cd frontend/webapp && npm run build && cd ../ux && npm run ux:bundle            # exit 0; prints main gz bytes vs baseline
# regression proof: import 'highcharts' eagerly in Main.js → exit 1 (main > +5 %); revert
bash scripts/ux-nightly.sh                                                       # exit 0 on the dev host; report/nightly/latest.md exists
```

### WP12 — Manual protocols (docs only, ½–1 day)
**Create:** `docs/reference/ux-harness.md` (how to run/record/ratchet/triage; links to this spec), `docs/reference/screen-reader-pass.md` (NVDA+Firefox and VoiceOver+Safari scripts per route class: landmarks, headings, popup open/close, verse navigation, form), `docs/reference/ux-heuristic-template.md` (Nielsen 10 + the house rules: black links, neutral secondary UI, gold `#c9a24b` accent, no `#345496`), `docs/reference/usability-test-plan.md` (5 tasks for a first visit: find a verse, open commentary, follow a person, switch dark mode, find a place on the map; 5 participants; think-aloud; metrics: completion, time, errors, SEQ). First executed pass goes to `docs/audits/<date>-first-visit-heuristic.md`.
**Acceptance:** files exist, link-check passes (`grep -o '](\S*\.md)' | xargs test -e`), no real user data.

---

## 7. CI plan

### On every PR / push to dev, prod, main (GitHub-hosted runner, no backend, no DB)
Extend `ci-build.yml` (same job, to reuse `frontend/webapp/build`):

| Step | Time | Gate |
|---|---|---|
| existing: backend tsc + `test:unit`, webapp `build` + `lint` + `vitest run` | ~5 min | yes |
| `cd ux && npm ci && npx playwright install --with-deps chromium` (browser cache keyed on playwright version) | ~1 min (cached) | infra |
| `npm run ux:lint` | seconds | yes (exit 3) |
| `npm run ux:bundle` | seconds | yes |
| `npx vite preview --port 8299 &` + `npm run ux -- --tag pr --mode fixture --project desktop-light,phone-light,phone-dark --check axe,layout,keyboard,journeys,states` | ≤ 7 min | yes (exit 1/2) |
| upload `ux/report` artifact `if: failure()`, append `report.md` to the step summary always | | |

Target: whole job ≤ 15 min. If the `ux` step exceeds 7 min, trim `--tag pr` routes (keep one route per view) rather than parallelising on a 2-vCPU runner.

### Nightly on the dev host (`scripts/ux-nightly.sh`, WP11)
Full matrix fixture run → live smoke + `e2e/run-readonly.sh` → fixture drift → i18n/visual/lifecycle/contrast advisories → Lighthouse. Output to `ux/report/nightly/` (gitignored). A failing nightly does not block anything; it is read by whoever opens the next PR (and by the agent at session start if asked).

### Triage
| Symptom | Classification | Action |
|---|---|---|
| exit 2, "no fixture for …" | PR changed a view's query | `npm run ux:record -- --routes <id>` on the dev host, commit the set |
| exit 2, ready timeout on all projects for one route | selector or app broke | fix the `ready` selector or the app; never quarantine a ready timeout |
| exit 1, axe/cls/tap/keyboard above baseline | real regression | fix; or ratchet with justification + quarantine entry ≤ 30 days |
| exit 1, journey fails only on `phone-*` | responsive regression | fix |
| exit 3 | privacy/size/lint | fix fixtures; a scrub hit means a root field belongs on the denylist |
| nightly `fixture-drift` | backend data moved | re-record in a chore PR; if content assertions moved, update the test, not the fixture |
| nightly visual diff | review the diff image; accept with `--update-baseline` only when intended | |

Flake policy: a check that fails and passes on rerun twice in 14 days goes into `quarantine.json` with a root-cause ticket; quarantine expiry fails lint, so flakes cannot be forgotten.

---

## 8. Risks and what NOT to do

1. **Do not run full-page pixel diffs, and do not gate on any pixel diff.** Fonts, antialiasing, scrollbars and infinite feeds make them flaky; the team will learn to click "accept". Element-level, advisory, linux-only, ≤ 25 shots.
2. **Do not let a browser test reach the network.** The Vite proxy points at **prod**; a half-mocked test is a prod read from CI. `UX_ASSERT_NO_EGRESS=1` is on in CI and the catch-all abort is non-optional in fixture mode.
3. **Do not record user content.** The denylist is in code, not in a README. Community/User/Study surfaces use synthetic data and run as guest. Screenshots of those surfaces stay masked (reuse the `MASK` list from `tileharness.mjs`).
4. **Do not use `waitForTimeout` as the ready signal.** Every route has a `ready` selector; the fixed 1–3 s settle windows exist only for CLS/axe measurement after `ready`, and are declared in one place (`harness.ts`).
5. **Do not gate on Lighthouse scores or heap deltas.** They vary with runner load; they are nightly advisories with trend lines.
6. **Do not duplicate L1 at L2.** If "Esc closes the popup" fails in Playwright but passes in vitest, the bug is in integration (focus/router), and that is the one journey to keep.
7. **Do not globally disable axe rules.** Per-route `axeExtra` with a comment and a quarantine expiry; the 51 `duplicate-id` nodes are a react-tooltip bug to fix, not a rule to hide.
8. **Do not parallelise Playwright on the dev host** (`--workers=1` lesson from `e2e/run-readonly.sh`); CI uses 2 workers max.
9. **Do not ratchet silently.** Baseline diffs are part of the PR review; `--update-baseline` without a justification line is a review block.
10. **Do not block PRs on dark-mode contrast of text over images/gradients** (axe cannot measure it reliably); that stays in the advisory sampler.
11. **`user-event` v12** is synchronous; new L1 tests should use `fireEvent` or upgrade `@testing-library/user-event` to v14 in a dedicated PR (then every existing `userEvent.*` call needs `await`). Do not mix within a file.
12. **Risk: `ready` selectors drift** as views are redesigned. Mitigation: selectors live only in `routes.ts`; the smoke check fails fast with exit 2, which is distinguishable from a regression.
13. **Risk: fixture churn** on routes whose combined queries change often (Home sampler). Mitigation: shape-matching fallback reports `warn:fuzzy-fixture` instead of failing; Home uses `synthetic/` for its user-content tiles and recorded sets only for editorial tiles.
14. **Risk: the preview server's SPA fallback** serving `index.html` for an aborted chunk. The chunk-failure test must abort at the network layer (`route.abort()`), not by 404, or it tests the wrong thing.

---

## 9. Backlog ticket → package map

| Ticket (Testing & QA list) | WP | Status in this spec |
|---|---|---|
| Visual baseline with mocked GraphQL | WP2 + WP9 | advisory, element-level |
| Layout-shift budget for every view (generalise `layout-check.mjs`) | WP4 | gate 0.10 |
| Dark-mode contrast sweep | WP3 (axe) + WP8 (sampler) | gate via axe baseline; sampler advisory |
| Responsive / tap-target sweep | WP4 | gate at 24 px, advisory at 44 px |
| Loading/empty/error state inventory | WP8 (+ WP7 at L1) | table column + browser check |
| i18n overflow sweep | WP9 | advisory |
| Keyboard-only audit | WP5 (+ WP6 at L1) | reachability gate, visibility advisory → gate |
| axe gate with non-increasing baseline | WP3 | gate |
| Screen-reader pass (manual) | WP12 | protocol |
| Heuristic template + first-visit pass | WP12 | protocol + first audit |
| Usability test plan | WP12 | plan |
| Lifecycle audit + route-loop leak harness | WP10 | nightly advisory |
| StrictMode pass | WP7 | L1 gate |
| Error-boundary / chunk-failure coverage | WP7 (+ WP10 browser) | L1 gate, browser gate after WP7 |
| Async-fetch safety | WP7 | L1 gate |
| Socket lifecycle tests | WP7 | L1 gate (mocked client) |
| Lighthouse budgets | WP11 | nightly advisory |
| Bundle budget | WP11 | CI gate |

---

## 10. Side effects on existing docs (for the agent executing WP1/WP11)
- CLAUDE.md "Architecture" still says React 17 and mentions Apollo for the frontend; correct it when WP1 lands (`React 19 + react-router 7; GraphQL via axios in models/BoMOnlineAPI.js`).
- `e2e/README.md` "Running in CI" paragraph is obsolete (a workflow exists); point it at `docs/reference/ux-harness.md` after WP12.
- `scripts/history-audit/README.md` gets a "superseded by `ux --check layout --routes history-*`" line in WP4.
