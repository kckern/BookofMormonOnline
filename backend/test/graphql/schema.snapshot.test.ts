/**
 * Schema contract gate. backend/schema/*.graphql is the frozen API contract that the webapp, the
 * Next SSR app and the bots all depend on. This test compares the schema the server actually builds
 * with a checked-in SDL snapshot:
 *   - a BREAKING change (removed/renamed field or type, changed type, new required arg ...) fails
 *     with a readable list — it is a contract change that needs a deliberate decision;
 *   - an ADDITIVE change fails only because the snapshot is stale: run `npm run schema:update`
 *     and commit the diff (so API changes are always visible in review).
 * No database or network is needed.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// Load graphql through Node's CommonJS entry, the same one the schema libraries (graphql-yoga) use.
// A plain `import ... from 'graphql'` resolves the ESM entry under Vite, and then every GraphQL type
// object is "from another module or realm".
const { buildSchema: buildSdlSchema, findBreakingChanges, findDangerousChanges, printSchema } = createRequire(import.meta.url)(
  'graphql',
) as typeof import('graphql');

const SNAPSHOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'schema.snapshot.graphql');

const { buildSchema } = await import('../../src/graphql/schema.js');
const current = printSchema(buildSchema());

describe('GraphQL schema snapshot', () => {
  if (process.env.UPDATE_SCHEMA_SNAPSHOT === '1') {
    it('updates test/schema.snapshot.graphql', () => {
      writeFileSync(SNAPSHOT, current + '\n');
      expect(existsSync(SNAPSHOT)).toBe(true);
    });
    return;
  }

  it('has a checked-in snapshot', () => {
    expect(existsSync(SNAPSHOT), 'missing test/schema.snapshot.graphql — run `npm run schema:update`').toBe(true);
  });

  it('introduces no breaking change relative to the snapshot', () => {
    const previous = buildSdlSchema(readFileSync(SNAPSHOT, 'utf8'));
    const breaking = findBreakingChanges(previous, buildSdlSchema(current));
    const lines = breaking.map((c) => `${c.type}: ${c.description}`);
    expect(
      lines,
      `Breaking GraphQL change:\n  ${lines.join('\n  ')}\nIf intended, run \`npm run schema:update\`, commit the snapshot and note the break in the PR.`,
    ).toEqual([]);
  });

  it('matches the snapshot exactly (additive changes must update it so they show up in review)', () => {
    const previous = readFileSync(SNAPSHOT, 'utf8').trimEnd();
    if (previous === current.trimEnd()) return;
    const dangerous = findDangerousChanges(buildSdlSchema(previous), buildSdlSchema(current)).map((c) => `${c.type}: ${c.description}`);
    expect.fail(
      `The built schema differs from test/schema.snapshot.graphql (additive/non-breaking). Run \`npm run schema:update\` and commit the diff.${
        dangerous.length ? `\nPotentially dangerous: ${dangerous.join('; ')}` : ''
      }`,
    );
  });
});

// Guard the checker itself: it must actually notice a removal and let an addition through.
describe('schema checker self-test', () => {
  const base = buildSdlSchema('type Query { a: String b: Int }');
  it('flags a removed field as breaking', () => {
    const next = buildSdlSchema('type Query { a: String }');
    expect(findBreakingChanges(base, next).map((c) => c.type)).toContain('FIELD_REMOVED');
  });
  it('flags a changed field type as breaking', () => {
    const next = buildSdlSchema('type Query { a: Int b: Int }');
    expect(findBreakingChanges(base, next).map((c) => c.type)).toContain('FIELD_CHANGED_KIND');
  });
  it('lets an added field through', () => {
    const next = buildSdlSchema('type Query { a: String b: Int c: Boolean }');
    expect(findBreakingChanges(base, next)).toEqual([]);
  });
});
