# UX harness (`ux/`)

Hermetic browser checks for `frontend/webapp`. Contract: `docs/specs/2026-11-30-ux-test-strategy.md` (read section 2 and 3 first).
Implemented so far: WP1 (workspace, runner, report, ratchet) and WP2 (record/replay, scrubber, lint, CI). Checks present: `smoke`, `layout` (overflow only).

## Run

```bash
cd frontend/webapp && npm run build                    # fixture mode serves the BUILT app via `vite preview`
cd ux && npm ci
npm run ux -- --check smoke,layout --tag pr            # fixture mode, ZERO network, 3 PR projects
npm run ux -- --check smoke --routes 'history-*' --project phone-dark
UX_ASSERT_NO_EGRESS=1 npm run ux -- --check smoke      # any non-allowlisted non-local request = infra failure (CI sets this)
npm run ux -- --mode live --base http://localhost:8201 --check smoke   # dev host only; real backend, no fixtures
npm run ux:lint                                        # pure node: fixture size/privacy, routes table, quarantine, baselines
```

`ux/node_modules` pins `@playwright/test` **1.60.0** exactly (via `overrides`) because the dev host already has chromium-1223 for that version (`~/.cache/ms-playwright`, shared with `frontend/next`). On a fresh machine run `npx playwright install chromium`. Node >= 22.18 (the `.mjs` bins import erasable `.ts` natively).
Flags: `--check a,b` `--routes id,glob*` `--tag pr|nightly` `--project p1,p2` `--mode fixture|live` `--base URL` `--update-baseline` `--grep re` `--workers n`.
Output: `ux/report/ux-report.json`, `ux/report/report.md` (gitignored; appended to `$GITHUB_STEP_SUMMARY`).

| Exit | Meaning |
|---|---|
| 0 | all gates pass (warns allowed) |
| 1 | a gate failed |
| 2 | infra: fixture miss, unmocked request, preview not reachable, ready timeout, no results at all |
| 3 | lint: privacy scrub hit, fixture over budget, expired quarantine, incomplete routes table (the runner lints first in fixture mode) |

### What is checked today (per route x project)
- `smoke`: `ready` selector visible; 0 `pageerror`; `<html data-theme>` equals the project theme; `console.error` count <= `baselines/console.json` (default 0). Network log: any fixture miss / unmocked proxied request / (with `UX_ASSERT_NO_EGRESS`) stray host => `infra`; shape-matched fixture => `warn`.
- `layout`: horizontal overflow <= 1 px on phone/tablet projects (CLS, tap targets, grid shape arrive with WP4).

### Proof that it fails loudly (self-test)
`UX_FAULT=overflow|pageerror` injects a deliberate defect (lib/observers.ts `injectFault`); never set it in CI.
```bash
UX_FAULT=overflow  npm run ux -- --check layout --routes about --project phone-light   # exit 1, "layout about [phone-light] FAIL"
UX_FAULT=pageerror npm run ux -- --check smoke  --routes about --project desktop-light # exit 1
mv fixtures/sets/about.json /tmp/ && npm run ux:lint                                    # exit 3 (route references missing set)
# fixture miss => exit 2:  temporarily delete an entry from fixtures/sets/<route>.json (lint still passes), run smoke => "no fixture for markdown", exit 2
```

## Add a route
Append to `ux/routes.ts`: `id` (also the fixture set name), `path`, `ready` (a selector that exists only once real content rendered; verify in the DOM, never use a timeout), `fixtures: ["core", "<id>", ...synthetic]`, and `flags.states` (or `states:"none"` + `statesReason`; lint insists). Then `npm run ux:record -- --routes <id> --truncate 40`, `npm run ux:lint`, run `smoke`.

## Add a check
Create `ux/checks/<name>.spec.ts` looping `selectedRoutes()`; call `openRoute(page, context, route, project)`; turn `netProblems(o.net).infra` and a missed `ready` into an `infra` row (throw only for a ready timeout so Playwright retries once); emit one `Row` per route x project with `emit()`. Gate failures are rows with `status:"fail"`, never thrown (no retry, no flake hiding). Ratchets: read `loadBaseline("<name>")`, compare with `compare()`, and teach `bin/ux.mjs --update-baseline` to write it (console.json is the example).

## Fixtures: record / refresh
```bash
cd ux
ROUTES=$(node -e "import('./routes.ts').then(m=>console.log(m.ROUTES.map(r=>r.id).filter(i=>i!=='frontdoor').join(',')))")
npm run ux:record -- --routes "$ROUTES" --truncate 40 --accept-redaction about:email    # dev host; backend must be up
npm run ux:record -- --routes frontdoor --truncate 20                                      # the Home sampler is big: cut harder to fit 400 KB
node bin/record.mjs --routes history-hub --dry-run                                         # temp dir + "fixture-drift" report
npm run ux:lint && git diff --stat ux/fixtures
```
Queries are keyed `sha1(lang|normalise(query))`: whitespace collapsed, `__typename` dropped, and **`token:"..."` stripped** (guest tokens are random per visit and must never be committed). Recording and replay both seed `Math.random` (`RANDOM_SEED`) and, for `clock` routes, fix the date, so the set of queries the Home sampler issues is the same each run. A request with no exact key falls back to the most recent entry with the same root-field set (`warn: fuzzy-fixture`); no match = 500 + infra.
`--truncate N` cuts arrays (depth <= 2) only in responses larger than 60 KB, and the cut is applied to the body **the page sees while recording**, not just the stored copy (otherwise the app's follow-up queries, e.g. the Home sampler's `scripture`, would differ between recording and replay and replay would miss). Other flags: `--scroll N` (scroll sweep, default 0: replay never scrolls), `--per-sig N`, `--base URL`, `--dry-run`.
Queries issued by every recorded route are hoisted into `sets/core.json` (needs >= 2 routes in the run). The `labels` dictionary is never truncated.

## Privacy rules (public repo)
1. Denylisted root fields (`lib/keys.mjs`: feed, channel, message, notification, user(s), profile, member, leaderboard, group, botlist, readstate, progress, studyhall, dm, bookmark) are **never written**; the recorder serves them live and relies on `fixtures/synthetic/*.json` (hand-written, "Test Reader A"). Community, study and user surfaces run as guest on synthetic data only.
2. `lib/scrub.mjs` redacts and reports e-mail, JWT/bearer, IPv4/IPv6 and `user_id|userId|nickname|avatar` values; any hit makes the recorder exit 3 and write nothing (`--accept-redaction route:kind` exists for editorial public text, currently only the contact e-mail on `/about`; the value is still redacted in the file). Own-host URLs (`bookofmormon.online`, `kckern.net`, `scripture.guide`) are rewritten to `https://example.org`.
3. `ux:lint` re-runs the scrubber over every committed set (synthetic sets: key rule off), fails on own-host strings outside `meta.base`, sets > 400 KB, total > 12 MB.
4. Never use a token when recording. Screenshots/traces stay under gitignored `ux/report`.

## Decisions (where the spec was silent)
- **Exit precedence:** infra (2) beats fail (1). A half-mocked page proves nothing, so fixing infra comes first.
- **Non-GraphQL same-origin proxy paths** (`/api`, `/fax/text|boxes`, `/{lang}/...`) are treated as *unmocked* => infra, because Vite preview would forward them to prod. `/fax/render` => placeholder; `/messenger` aborted (+ websocket closed) as expected noise, not infra.
- **Egress:** third-party hosts on a known list (analytics, Google, Facebook, Kakao, Naver) are aborted by design and are not egress. Any other non-local host is aborted and reported; under `UX_ASSERT_NO_EGRESS=1` it is infra. Images from any host are answered with the placeholder locally. Fixture-mode Chromium also launches with a dead proxy (`127.0.0.1:9`, bypass localhost) so nothing can leave even if routing failed.
- **`ERR_BLOCKED_BY_CLIENT` console lines** (our own aborts) are excluded from the `console.error` ratchet.
- **Synthetic fixtures** match by root-field set (no hash; hand-written entries cannot know it). They are loaded after recorded sets, so they win.
- **Baseline keys** are `routeId.project`. `--update-baseline` rewrites the console baseline from the run's `smoke` rows (never from infra rows).
- **CI:** `.github/workflows/ci-build.yml` step "UX harness" runs lint then `--tag pr --check smoke,layout` (3 projects, ~2 min, `UX_WORKERS=2`, `UX_ASSERT_NO_EGRESS=1`) right after the webapp build/bundle budget; report uploaded as an artifact on failure. It needs no backend: `vite preview` of the build + fixtures. Not done: Playwright browser cache.
- **Console ratchet is advisory in live mode** (the Vite dev server emits React dev warnings); the baseline is measured on the production build, and `--update-baseline` is ignored in live mode.
- **Spec 7 says the CI step should include axe/keyboard/journeys/states**; those checks do not exist yet, so the step runs only what exists.
- **Retries:** `retries: 1`, but only a ready-timeout throws, so only infra flakes retry.
- **Seeded `Math.random`** in fixture mode (not in live mode): without it the Home sampler's query set drifts and fixtures cannot be exhaustive.
- The webapp build is required locally; `ux/playwright.config.ts` starts `vite preview` on :8299 with `REACT_APP_LOCAL_BACKEND_PORT=1` so even an escaped proxy request hits a dead port, not prod.

## Routes deliberately left out of the table
- `history-1820s-ny-pa`: flag `history1820s` is dark in production builds (it redirects to `/history`), and fixture mode serves a production build. Re-add with a `?ff=` override when the check needs it.
- `history-reception-1835`: the page filters a 580-document `history` response by year on the client; the fixture is 1 MB (budget 400 KB) and truncating it empties the page on phones. Needs a recorder that can slice by field.
- Not yet in the table (spec 3.4 lists them): `home-feed`, `page-1-nephi-1`, `commentary`, `theater`, person/place detail, `map`, `timeline`, `matters-*`, `study-faith`, `fax*`, `analysis`, `chiasmus`, `contact`, `user-guest`, `notfound-commentary`. Added as their checks arrive.

## Open / not done (later WPs)
axe, CLS/tap-target/grid checks, keyboard, journeys, states, i18n/visual/lifecycle, bundle budget, nightly script (WP3-WP11); Playwright browser cache in CI; only `smoke` + `layout` run in CI.
