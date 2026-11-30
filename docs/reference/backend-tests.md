# Backend tests: unit vs integration

`backend/` has two vitest projects so CI never needs a database:

| Script | Config | What runs | Where |
|---|---|---|---|
| `npm run test:unit` | `vitest.config.ts` | every `*.test.ts` **except** `*.int.test.ts` — no DB, no network | CI (`ci-build.yml`) and anywhere |
| `npm run test:int` | `vitest.int.config.ts` | only `*.int.test.ts` — query the live **read-only** dev database | dev host, with the backend env loaded |
| `npm test` | — | unit, then integration | dev host |

`test/setup/dummy-env.ts` gives `MYSQL_HOST/USER/PASSWORD` harmless defaults with `||=` (config/env.ts parses them at import), so unit tests load on a clean runner but a real value always wins.

Run the integration set on the dev host:
`scripts/run-with-infisical-env.sh backend /run/user/$UID/t.env npm run test:int` (dev's DB user is read-only, so tests that write need a writable DB and are expected to fail there; they are slow, some take 20–30 s per test over the tunnel).

Measured 2026-11-29 on a clean checkout, no credentials: unit **93 files / 643 tests pass in ~18 s**; before the split, 55 of 121 files failed on missing env or a database connection.

## Integration baseline (dev host, 2026-11-29)
`npm run test:int` with the dev credentials: **25 files, 12 pass, 13 fail; 173 tests pass, 43 fail, 11 skipped, ~6 min**. The failures are environmental, not regressions in the code under test: ~29 timeouts at the 30 s limit (the home-sampler and fax tests are slow over the database tunnel), ~12 writes denied by the read-only dev DB user (`avatarAssets`, `passwordreset`, `homesampler-wave1`, `readingplan/mutations` need a writable DB), and a handful of assertions (`passage-xrels`, `fax/showcase`, `group`, `homesampler`) that depend on live data. Treat this as the known baseline; do not gate anything on it. Triage ticket: "Integration suite: 43 failures on the dev host".

## Files named `*.int.test.ts` (25) — all need the live DB or its environment
| File |
|---|
| `test/fax/golden.int.test.ts` |
| `test/fax/resolve.int.test.ts` |
| `test/fax/route.int.test.ts` |
| `test/fax/showcase.int.test.ts` |
| `test/graphql/faxpage-imagefile.int.test.ts` |
| `test/graphql/group.int.test.ts` |
| `test/graphql/homesampler-archive.int.test.ts` |
| `test/graphql/homesampler-commentary-duds.int.test.ts` |
| `test/graphql/homesampler-commentary-location.int.test.ts` |
| `test/graphql/homesampler-matters.int.test.ts` |
| `test/graphql/homesampler-wave1.int.test.ts` |
| `test/graphql/homesampler.int.test.ts` |
| `test/graphql/mutations.int.test.ts` |
| `test/graphql/passage-xrels.int.test.ts` |
| `test/graphql/xrels-people-places.int.test.ts` |
| `test/mail/passwordreset.int.test.ts` |
| `test/messaging/avatarAssets.int.test.ts` |
| `test/messaging/bots.int.test.ts` |
| `test/messaging/channels.int.test.ts` |
| `test/messaging/community-graphql.int.test.ts` |
| `test/messaging/readstate.int.test.ts` |
| `test/messaging/users.int.test.ts` |
| `test/readingplan/generate.int.test.ts` |
| `test/readingplan/mutations.int.test.ts` |
| `test/readingplan/scope.int.test.ts` |

When you add a test that queries the database, name it `*.int.test.ts`; otherwise leave it `*.test.ts` and keep it hermetic.

Dated plans and audits under `docs/` cite these files by their **old names** (`x.test.ts`); they are the same tests, now `x.int.test.ts`. Earlier notes that call some of them "known-failing, environmental" (e.g. `docs/plans/2026-07-15-home-sampler-redesign.md`) were describing exactly this set.
