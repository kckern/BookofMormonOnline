/**
 * test/graphql/homesampler.test.ts
 *
 * Contract tests for the `homesampler` GraphQL query (Home Sampler Redesign).
 * Written TDD-first: the SDL exists (schema/HomeSampler.graphql) but the resolver
 * does NOT yet, so `homesampler` resolves to null and these assertions fail. That
 * red state is expected — the resolver lands in a later task.
 *
 * Operations execute through the yoga instance itself (not the raw `graphql`
 * package) so the schema and executor share one graphql realm — this avoids
 * vitest's cross-realm GraphQLSchema error and exercises the real HTTP → yoga →
 * resolver path. Queries are READ-ONLY, running against the live DB with the
 * read-only `reader` user.
 *
 * Design contract asserted here (so the future resolver matches):
 *   - people   → exactly 8 rows, each with a slug
 *   - places   → exactly 5 rows
 *   - fax      → 1 object with a slug
 *   - commentary → 1 object with an id and substantive text (>500 chars)
 *   - contents → 1 Division with a slug
 *   - sampling is deterministic per seed, varies across seeds
 *   - with no seed, the resolver generates a positive integer seed and echoes it
 */

import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createYoga } from 'graphql-yoga';
import { getDb, closeDb } from '../../src/data/db.js';
import { buildSchema } from '../../src/graphql/schema.js';
import { buildContext } from '../../src/graphql/context.js';

const db = getDb();
let yoga: ReturnType<typeof createYoga>;

beforeAll(async () => {
  yoga = createYoga({
    schema: buildSchema(),
    context: () => buildContext(db, 'en'),
  });
  // Prime the mysql2 pool so the first parallel timed assertion runs warm
  // (a cold pool can exceed vitest's 5s default on "varies across seeds").
  await db.selectFrom('bom_people').select('slug').limit(1).execute();
});

afterAll(async () => {
  await closeDb();
});

const QUERY = /* GraphQL */ `
  query Sampler($seed: Int) {
    homesampler(seed: $seed) {
      seed
      people { slug name }
      places { slug name }
      fax { slug title }
      commentary { id title text }
      contents { slug title }
    }
  }
`;

type Sampler = {
  seed: number;
  people: { slug: string; name: string | null }[];
  places: { slug: string; name: string | null }[];
  fax: { slug: string; title: string | null } | null;
  commentary: { id: string; title: string | null; text: string | null } | null;
  contents: { slug: string | null; title: string | null } | null;
};

/** Execute the sampler query through yoga and return the `homesampler` payload. */
async function exec(seed?: number): Promise<Sampler> {
  const res = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { seed } }),
  });
  const body = (await res.json()) as {
    data?: { homesampler: Sampler | null };
    errors?: Array<{ message: string }>;
  };
  if (body.errors?.length) {
    throw new Error(`GraphQL errors: ${body.errors.map((e) => e.message).join('; ')}`);
  }
  return body.data!.homesampler as Sampler;
}

/** Execute an arbitrary sampler query through yoga and return the parsed body. */
async function gql(query: string): Promise<{ data?: { homesampler?: { relationship?: { hubType: string; edges: { reverse: boolean | null }[] } | null } } }> {
  const res = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query }),
  });
  return res.json();
}

describe('homesampler', () => {
  it('returns a full sampler payload', async () => {
    const s = await exec(12345);
    expect(s.people).toHaveLength(24);
    expect(s.people.every((p) => p.slug)).toBe(true);
    expect(s.places).toHaveLength(17);
    expect(s.fax?.slug).toBeTruthy();
    expect(s.commentary?.id).toBeTruthy();
    expect(s.contents?.slug).toBeTruthy();
    expect(s.seed).toBe(12345);
  });

  it('is deterministic for the same seed', async () => {
    const [a, b] = await Promise.all([exec(777), exec(777)]);
    expect(a.people.map((p) => p.slug)).toEqual(b.people.map((p) => p.slug));
    expect(a.places.map((p) => p.slug)).toEqual(b.places.map((p) => p.slug));
    expect(a.commentary?.id).toBe(b.commentary?.id);
    expect(a.fax?.slug).toBe(b.fax?.slug);
    expect(a.contents?.slug).toBe(b.contents?.slug);
  });

  it('varies across seeds', async () => {
    const [a, b] = await Promise.all([exec(1001), exec(2002)]);
    expect(a.people.map((p) => p.slug)).not.toEqual(b.people.map((p) => p.slug));
  });

  it('generates and echoes a seed when none is given', async () => {
    const s = await exec(undefined);
    expect(Number.isInteger(s.seed)).toBe(true);
    expect(s.seed).toBeGreaterThan(0);
    expect(s.people).toHaveLength(24);
  });

  it('samples only substantive commentary', async () => {
    const s = await exec(4242);
    expect((s.commentary?.text ?? '').length).toBeGreaterThan(500);
  });

  // A "destination-side" hub is one whose edges point back at it: the edges are flagged `reverse`.
  // (Hub TYPE no longer tells you this: every hub in the pool is currently a matter.)
  const SEEDS = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89];
  const relationships = async () => {
    const out: Array<{ hubType: string; edges: Array<{ reverse: boolean }> }> = [];
    for (const seed of SEEDS) {
      const body = await gql(`{ homesampler(seed: ${seed}) { relationship { hubType edges { reverse } } } }`);
      const rel = body.data?.homesampler?.relationship;
      if (rel) out.push(rel);
    }
    return out;
  };

  it('hub pool includes destination-side hubs across seeds', async () => {
    const rels = await relationships();
    expect(rels.length).toBeGreaterThan(0);
    expect(rels.some((r) => r.edges.length > 0 && r.edges.every((e) => e.reverse === true))).toBe(true);
  }, 180000); // loops 10 seeds x ~6-15 s over the DB tunnel

  it('a hub marks its edges consistently: all reverse (destination-side) or none', async () => {
    const rels = await relationships();
    expect(rels.length).toBeGreaterThan(0);
    for (const r of rels) {
      const flags = new Set(r.edges.map((e) => e.reverse));
      expect(flags.size, `mixed reverse flags in a ${r.hubType} hub`).toBeLessThanOrEqual(1);
    }
  }, 180000);
});

// Server-side window cache: a no-seed ("front-door") request resolves to a
// DETERMINISTIC per-window seed so every visitor shares one cacheable homepage
// that quietly cycles as 6h buckets advance. An explicit seed still overrides it.
describe('homesampler window cache', () => {
  it('serves a deterministic window seed when none is given', async () => {
    const [a, b] = await Promise.all([exec(), exec()]);
    expect(a.seed).toBe(b.seed);
    expect(a.seed).toBeGreaterThan(0);
    // and the shared sample is identical (proves it is the same computed payload)
    expect(a.people.map((p) => p.slug)).toEqual(b.people.map((p) => p.slug));
  });

  it('still honors an explicit seed (manual refresh / infinite scroll)', async () => {
    const s = await exec(31337);
    expect(s.seed).toBe(31337);
  });

  // The goal: a warm cache makes the request effectively instant. Cold pays the
  // ~25-query compute; the very next request for the same window is served from
  // memory. Uses a seed unique to this test so it starts genuinely cold.
  it('warms cold then serves the next request instantly', async () => {
    const seed = 24680135;
    const t0 = Date.now();
    await exec(seed);
    const coldMs = Date.now() - t0;

    const t1 = Date.now();
    const warm = await exec(seed);
    const warmMs = Date.now() - t1;

    expect(warm.seed).toBe(seed);
    expect(warmMs).toBeLessThan(500); // cache hit — no DB compute
    expect(coldMs).toBeGreaterThan(warmMs); // cold clearly paid the compute
  });
});
