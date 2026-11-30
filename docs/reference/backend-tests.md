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

Measured 2026-11-29 on a clean checkout, no credentials: unit **94 files / 656 tests pass in ~15 s**; before the split, 55 of 121 files failed on missing env or a database connection. (`avatarAssets` was first moved to the integration set by mistake; it is a hermetic test and runs in the unit set.)

## Integration baseline (dev host, 2026-11-29)
`npm run test:int` with the dev credentials: **24 files — 23 pass, 1 skipped; 200 tests pass, 15 skipped, 0 fail; ~8.4 min** (files run one at a time: `fileParallelism: false`, because ~24 parallel pools exhausted the remote DB and the resolvers swallow those errors into empty lists, which looked like flaky "expected 0 to be greater than 0" failures). The integration project uses a 120 s test timeout (the unit project keeps 30 s) because the dev DB is reached through an SSH tunnel and home-sampler / fax-page / community queries routinely take 5–60 s.

Skipped on the dev host (15), all with a reason in the test:
- 9 need a **writable** DB (the dev user is read-only by design): `readingplan/mutations` (6), `mail/passwordreset` (3). `test/helpers/dbWritable.ts` reads the user's grants and the tests skip cleanly; run them against a writable DB to cover them.
- 5 in `graphql/mutations.int.test.ts` were already conditional.
- 1 in `faxpage-imagefile`: the un-indexed-edition test hunts random sampler seeds and skips if none turns up within a 90 s budget.

What was fixed to get here (from 13 failing files / 43 failing tests): stale tests updated to current product behaviour — `botlist` requires authentication (C-5: anonymous gets `[]`, now asserted), `homethread` needs a channel the DB-configured channel policy lets anonymous users read (a `custom_type = 'public'` channel can be policy-private), `resolveDerivedAvatars` is deliberately non-blocking (that file never needed a DB and moved back to the unit set), relationship hubs/edges can be `matter` / `group` / `object` and their `reverse` flag is uniform per hub; hard-coded live-data fixtures replaced by lookups (`group` slug).

## Files named `*.int.test.ts` (24) — all need the live DB or its environment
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

## GraphQL schema snapshot
`test/graphql/schema.snapshot.test.ts` (unit set, no DB) compares the schema the server builds with `backend/test/schema.snapshot.graphql`. A **breaking** change (removed/renamed field or type, changed type, new required argument) fails with the list of changes; a **non-breaking** change fails only because the snapshot is stale. After an intended change run `npm run schema:update` and commit the snapshot diff so API changes are visible in review.
