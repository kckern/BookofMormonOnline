import { defineConfig } from 'vitest/config';

// INTEGRATION tests: query the live (read-only) database. Run on the dev host with the backend
// environment loaded, e.g. `scripts/run-with-infisical-env.sh backend /run/user/$UID/t.env npm run test:int`.
export default defineConfig({
  test: {
    setupFiles: ['./test/setup/dummy-env.ts'],
    include: ['test/**/*.int.test.ts'],
    // One file at a time: every file opens its own pool to the same remote DB, and running ~24 in
    // parallel exhausts it; the resolvers swallow those errors and return [], which showed up as
    // flaky "expected 0 to be greater than 0" failures that pass when a file is run alone.
    fileParallelism: false,
    // The dev DB is remote, reached through an SSH tunnel: home-sampler, fax-page and community
    // queries routinely take 5-60 s here (the unit project keeps the strict 30 s).
    hookTimeout: 120_000,
    testTimeout: 120_000,
  },
});
