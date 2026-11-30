import { defineConfig } from 'vitest/config';

// INTEGRATION tests: query the live (read-only) database. Run on the dev host with the backend
// environment loaded, e.g. `scripts/run-with-infisical-env.sh backend /run/user/$UID/t.env npm run test:int`.
export default defineConfig({
  test: {
    setupFiles: ['./test/setup/dummy-env.ts'],
    include: ['test/**/*.int.test.ts'],
    hookTimeout: 30_000,
    testTimeout: 30_000,
  },
});
