# Isolated study chat

Run from the repository root with Node 24, installed backend, webapp and UX dependencies, and Playwright Chromium. Use a dedicated disposable MySQL instance on 127.0.0.1. Never load production credentials or data. Keep backend and webapp dotenv files out of the worktree.

The operator provisions a synthetic schema matching backend/codegen/db.d.ts and the messenger migrations, including the unique user, token, channel, membership, shortlink and message keys. Include synthetic UI labels and passage data for reading scenarios. Provision study_chat_test_marker with purpose='isolated' separately. Grant the local account only SELECT, INSERT, UPDATE and DELETE on bom_study_test.*. Run one harness at a time against that database because legacy tests discover rows with LIMIT 1.

Load only MYSQL_HOST=127.0.0.1, MYSQL_PORT, MYSQL_DB=bom_study_test, MYSQL_USER and MYSQL_PASSWORD from a protected local file. In this managed workspace use the following commands.

```bash
set -a
source .superpowers/sdd/2026-12-29-study-groups-live-chat/study.env
set +a
SC() {
  STUDY_CHAT_TEST=1 backend/node_modules/.bin/tsx backend/scripts/study-chat/run.ts "$@"
}
npm --prefix backend run test:unit -- test/studyChat/target.test.ts
SC int test/studyChat/fixtures.int.test.ts
SC unit test/realtime
SC unit test/messaging/community-graphql-auth.test.ts
SC browser isolation.spec.ts
SC browser all
```

The direct guard test runs offline. SC verifies the database, grants and marker before seeding. Folder and file filters select the matching backend suite. Integration and persisted community GraphQL tests use SANDBOX=0. The socket and remaining unit tests use SANDBOX=1. The runner generates an operator token for backend tests. Never supply a token or write-account override.

Browser runs require Linux with readable `/proc/net/tcp` and child file descriptors. The runner checks that Fastify and Vite own their loopback listeners before starting Playwright. It invokes `ux/node_modules/.bin/playwright test --config ux/study-chat/playwright.config.ts` from the root.

The readers fixture allows Vite's owned origin and locally resolved staging.study.test and apex.study.test aliases on its port. It refuses HTTP redirects, including same-origin redirects. Navigate directly to the final path. Each reader signs in through the form in a separate context and the fixture verifies the session table. Vite receives no fixture credentials. Tracing, screenshots and video are disabled.

Import fixture(), seedRoots(channelUrl, count) and rootIds(channelUrl) from backend/scripts/study-chat/fixtures in Node tests only. The private, open and public groups include operator and member. Solo belongs to operator. Additional join candidates belong to member, including a private shortlink that must deny direct enrollment. A study bot starts outside all groups. Each seedRoots batch shares a timestamp. Root IDs sort by descending timestamp then descending ID. The runner cleans its seeded groups, sessions and users in finally. Scenarios creating extra groups must remove those by exact ID in their own teardown.

## Presence

Run `SC unit test/realtime/lifecycle.test.ts test/messaging/presence.test.ts` for controlled-clock coverage and `SC browser presence.spec.ts` for both widths. Neither needs Redis. Run `SC int test/messaging/presence.int.test.ts` to verify the memory path against the isolated MySQL fixture.

To include real Redis, use a disposable Redis 7 instance with TCP disabled, an empty database 15 and a Unix socket owned by the current user with mode 700 or 600. Supply its absolute path for this command only. The test checks the socket and empty database before writing, exercises refresh and final close, and cleans up its own entries without flushing.

```bash
STUDY_REDIS_SOCKET=/absolute/path/to/private-test.sock SC int test/messaging/presence.int.test.ts
```
