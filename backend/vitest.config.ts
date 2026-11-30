import { defineConfig, configDefaults } from 'vitest/config';

// Default config = UNIT tests: no database, no network, safe on a CI runner (`npm run test:unit`).
// Files that need the live (read-only) dev database or its environment are named `*.int.test.ts`
// and run only through `npm run test:int` (vitest.int.config.ts) on the dev host.
export default defineConfig({
  test: {
    setupFiles: ['./test/setup/dummy-env.ts'],
    exclude: [...configDefaults.exclude, '**/*.int.test.ts'],
    // Module collection alone can take 8-10 s on a cold vite transform cache.
    hookTimeout: 30_000,
    testTimeout: 30_000,
  },
});
