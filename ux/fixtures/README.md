# ux/fixtures

Recorded GraphQL responses replayed by `page.route()` (spec `docs/specs/2026-11-30-ux-test-strategy.md` section 2).
Public repo: **nothing here may be user data, a credential, or an internal host.**

- `sets/<routeId>.json` recorded from the dev host, one file per route; `sets/core.json` = queries every route issues.
- `synthetic/*.json` HAND-WRITTEN stand-ins for anything user-content (community, notifications, study). Obviously fake names ("Test Reader A").
- `variants/*.json` per-root-field overrides for empty / error / slow states.
- `assets/placeholder-1200x800.png` answers every image request (layout checks measure reserved space, not CDN speed).

Re-record: `cd ux && npm run ux:record -- --routes <id|all> --truncate 40` (dev host, backend reachable).
The recorder never sends a token, never writes denylisted root fields (`lib/keys.mjs`), and exits 3 on any scrub hit.
Then `npm run ux:lint` and review `git diff --stat ux/fixtures`. Full guide: `docs/reference/ux-harness.md`.
