import { describe, it, expect, vi, beforeEach } from 'vitest';

process.env.MYSQL_HOST ||= 'test';
process.env.MYSQL_USER ||= 'test';
process.env.MYSQL_PASSWORD ||= 'test';
import Fastify from 'fastify';
import { Kysely, MysqlAdapter, MysqlQueryCompiler, MysqlIntrospector, DummyDriver, type DatabaseConnection, type QueryResult, type CompiledQuery } from 'kysely';

vi.mock('../../src/auth/sessionStore.js', () => ({
  verifyToken: vi.fn(async (_db: unknown, token: string) => (token === 'good-token-1234567890' ? { userId: 'kc' } : null)),
}));
const { env } = await import('../../src/config/env.js');
const {
  parseTarget, parseLang, parseLimit, canWriteTranslations, plainNarration, plainText, translateRoutes, TARGETS,
} = await import('../../src/http/translate.js');

const queries: { sql: string; params: readonly unknown[] }[] = [];
const dummyDb = new Kysely<any>({
  dialect: {
    createAdapter: () => new MysqlAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (db) => new MysqlIntrospector(db),
    createQueryCompiler: () => new MysqlQueryCompiler(),
  },
  log: (e) => { if (e.level === 'query') queries.push({ sql: e.query.sql, params: e.query.parameters }); },
});

async function app() {
  const a = Fastify();
  await a.register(translateRoutes, { db: dummyDb });
  return a;
}
const auth = { authorization: 'Bearer good-token-1234567890' };
beforeEach(() => { queries.length = 0; env.TRANSLATOR_USERS = ''; });

describe('validation helpers', () => {
  it('only accepts whitelisted table/refkey pairs', () => {
    expect(parseTarget('bom_people', 'name').ok).toBe(true);
    expect(parseTarget('bom_people', 'desc').ok).toBe(false);
    expect(parseTarget('bom_user', 'name').ok).toBe(false);
    expect(parseTarget('bom_people; DROP TABLE x', 'name').ok).toBe(false);
    expect(parseTarget('__proto__', 'name').ok).toBe(false);
    expect(parseTarget('bom_people', 'name` FROM bom_user -- ').ok).toBe(false);
    for (const [t, keys] of Object.entries(TARGETS)) for (const k of keys) expect(parseTarget(t, k).ok).toBe(true);
  });
  it('lang must be a supported code (ja normalises to jp is not in the default list)', () => {
    expect(parseLang('ko')).toEqual({ ok: true, value: 'ko' });
    expect(parseLang("ko' OR 1=1").ok).toBe(false);
    expect(parseLang('zz').ok).toBe(false);
    expect(parseLang(undefined).ok).toBe(false);
  });
  it('limit is bounded', () => {
    expect(parseLimit(undefined)).toBe(100);
    expect(parseLimit(25)).toBe(25);
    expect(parseLimit(1e9)).toBe(500);
    expect(parseLimit('abc')).toBe(100);
    expect(parseLimit(-3)).toBe(100);
  });
  it('write allowlist is empty by default and exact-match', () => {
    expect(canWriteTranslations('kc')).toBe(false);
    env.TRANSLATOR_USERS = ' kc , bob ';
    expect(canWriteTranslations('kc')).toBe(true);
    expect(canWriteTranslations('k')).toBe(false);
  });
  it('strips reference markup and tags like the original', () => {
    expect(plainNarration('{Mặc Môn|mormon2} and [Alma|alma2]')).toBe('Mặc Môn and Alma');
    expect(plainText('<p>He _said_ it.\n  [i]3[/i]</p>')).toBe('He said it.');
  });
});

describe('POST /translate', () => {
  it('401 without a valid bearer token (body user is not trusted)', async () => {
    const a = await app();
    const r = await a.inject({ method: 'POST', url: '/translate', payload: { action: 'list', user: 'admin' } });
    expect(r.statusCode).toBe(401);
    const r2 = await a.inject({ method: 'POST', url: '/translate', headers: { authorization: 'Bearer nope' }, payload: { action: 'list' } });
    expect(r2.statusCode).toBe(401);
    expect(queries).toHaveLength(0);
  });
  it('list: identifiers come from the whitelist, values are bound, limit is applied', async () => {
    const a = await app();
    const r = await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'list', table: 'bom_people', refkey: 'name', lang: 'ko', limit: 7, user: 'someone-else' } });
    expect(r.statusCode).toBe(200);
    const q = queries.at(-1)!;
    expect(q.sql).toContain('`bom_people`');
    expect(q.sql).toContain('p.`name`');
    expect(q.sql).toContain('p.`slug`');          // bom_people joins on slug
    expect(q.sql).toMatch(/LIMIT \?/);
    expect(q.params).toEqual(['name', 'ko', 'kc', 7]); // acting user is the token's, not the body's
  });
  it('list rejects injection attempts before touching the database', async () => {
    const a = await app();
    for (const payload of [
      { action: 'list', table: 'bom_user', refkey: 'name' },
      { action: 'list', table: 'bom_people', refkey: 'name` FROM bom_user -- ' },
      { action: 'list', table: 'bom_people', refkey: 'name', lang: "ko' OR 1=1 --" },
    ]) {
      const r = await a.inject({ method: 'POST', url: '/translate', headers: auth, payload });
      expect(r.statusCode).toBe(400);
    }
    expect(queries).toHaveLength(0);
  });
  it('context: needs lang and guid, rejects unknown tables', async () => {
    const a = await app();
    expect((await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'context', table: 'bom_page', guid: 'g' } })).statusCode).toBe(400);
    expect((await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'context', table: 'bom_page', lang: 'ko' } })).statusCode).toBe(400);
    expect((await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'context', table: 'bom_user', guid: 'g', lang: 'ko' } })).statusCode).toBe(400);
    expect(queries).toHaveLength(0);
  });
  it('context for a page runs bound queries', async () => {
    const a = await app();
    const r = await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'context', table: 'bom_page', guid: 'abc', lang: 'ko' } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ section_titles: [], page_images: [], page_people: [] });
    expect(queries.length).toBe(3);
    for (const q of queries) expect(q.params).toContain('abc');
    expect(queries.every((q) => !q.sql.includes('abc'))).toBe(true);
  });
  it('writes are off unless the user is allowlisted', async () => {
    const a = await app();
    const upd = { action: 'update', id: 5, value: 'new text' };
    expect((await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: upd })).statusCode).toBe(403);
    expect((await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'audit', id: 5, score: 1 } })).statusCode).toBe(403);
    expect(queries).toHaveLength(0);
    env.TRANSLATOR_USERS = 'kc';
    const ok = await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: upd });
    expect(ok.json()).toEqual({ success: true });
    expect(queries.at(-1)!.params).toEqual(['new text', 'kc', 5]);
    const au = await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'audit', id: 5, score: 1 } });
    expect(au.json()).toEqual({ success: true });
    expect(queries.at(-1)!.params).toEqual(['kc', 1, 5]);
  });
  it('write input is validated', async () => {
    env.TRANSLATOR_USERS = 'kc';
    const a = await app();
    for (const payload of [
      { action: 'audit', id: 5, score: 7 }, { action: 'audit', id: 'x', score: 1 }, { action: 'update', id: 5, value: 'a'.repeat(20001) }, { action: 'update', id: -1, value: 'x' },
    ]) expect((await a.inject({ method: 'POST', url: '/translate', headers: auth, payload })).statusCode).toBe(400);
    expect((await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'nope' } })).statusCode).toBe(404);
  });
});


describe('row-child context (narration / connection / capsulation)', () => {
  // A driver that answers queries from a tiny script so the whole flow runs through real compiled SQL.
  class ScriptedDriver extends DummyDriver {
    constructor(private script: (sql: string, params: readonly unknown[]) => unknown[]) { super(); }
    override async acquireConnection(): Promise<DatabaseConnection> {
      const script = this.script;
      return {
        async executeQuery<R>(q: CompiledQuery): Promise<QueryResult<R>> { return { rows: script(q.sql, q.parameters) as R[] }; },
        async *streamQuery() { /* unused */ },
      };
    }
  }
  const scripted = (script: (sql: string, params: readonly unknown[]) => unknown[]) =>
    new Kysely<any>({ dialect: { createAdapter: () => new MysqlAdapter(), createDriver: () => new ScriptedDriver(script), createIntrospector: (db) => new MysqlIntrospector(db), createQueryCompiler: () => new MysqlQueryCompiler() } });

  it('walks item → section row → section and returns title, same-row siblings and people', async () => {
    const calls: { sql: string; params: readonly unknown[] }[] = [];
    const db = scripted((s, p) => {
      calls.push({ sql: s, params: p });
      if (/from `bom_narration` where guid/i.test(s)) return [{ parent: 'ROW1' }];
      if (/from bom_sectionrow/i.test(s)) return [{ parent: 'SEC1' }];
      if (/from bom_text t join bom_translation/i.test(s)) return [{ value: '<p>He _saw_ a pillar of fire.</p>' }, { value: 'x'.repeat(500) }];
      if (/from bom_text/i.test(s)) return [{ slug: 'lehi1', name: 'Lehi', title: null, slug_count: 4 }];
      if (/refkey = 'title'/i.test(s)) return [{ value: 'The Vision' }];
      if (/from `bom_narration` c/i.test(s)) return [{ value: 'Other {Lehi|lehi1} synopsis' }];
      if (/from `bom_connection` c/i.test(s)) return [{ value: 'Colonization' }];
      if (/from `bom_capsulation` c/i.test(s)) return [];
      return [];
    });
    const { rowChildContext } = await import('../../src/http/translate.js');
    const out = await rowChildContext(db, 'bom_narration', 'NARR1', 'ko');
    expect(out).toEqual({
      section_title: 'The Vision',
      passage: ['He saw a pillar of fire.', `${'x'.repeat(400)}…`],
      row_siblings: [{ kind: 'Synopsis', text: 'Other Lehi synopsis' }, { kind: 'Connection', text: 'Colonization' }],
      section_people: [{ slug: 'lehi1', name: 'Lehi', title: null, slug_count: 4 }],
    });
    // values are bound, never interpolated; the item itself is excluded from its siblings
    expect(calls.every((c) => !c.sql.includes('NARR1') && !c.sql.includes('ROW1') && !c.sql.includes('SEC1'))).toBe(true);
    expect(calls.some((c) => /c\.guid <> \?/.test(c.sql) && c.params.includes('NARR1'))).toBe(true);
  });

  it('returns an error object for an unknown item and the route answers 200 with it', async () => {
    const db = scripted(() => []);
    const { rowChildContext } = await import('../../src/http/translate.js');
    expect(await rowChildContext(db, 'bom_connection', 'nope', 'ko')).toEqual({ error: 'Not found' });
  });

  it('POST /translate context accepts the three tables and still rejects others', async () => {
    const a = await app();
    for (const table of ['bom_narration', 'bom_connection', 'bom_capsulation']) {
      const r = await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'context', table, guid: 'g1', lang: 'ko' } });
      expect(r.statusCode).toBe(200);
      expect(r.json()).toEqual({ error: 'Not found' }); // dummy driver has no rows
    }
    const bad = await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'context', table: 'bom_user', guid: 'g1', lang: 'ko' } });
    expect(bad.statusCode).toBe(400);
  });
});


describe('audit counts', () => {
  class CountDriver extends DummyDriver {
    seen: { sql: string; params: readonly unknown[] }[] = [];
    override async acquireConnection(): Promise<DatabaseConnection> {
      const seen = this.seen;
      return {
        async executeQuery<R>(q: CompiledQuery): Promise<QueryResult<R>> {
          seen.push({ sql: q.sql, params: q.parameters });
          // mysql returns SUM()/COUNT() as strings or null; emulate for bom_people/name only
          const rows = /from `bom_people` p/i.test(q.sql) ? [{ refkey: 'name', total: '12', needs: '3', unaudited: '5' }] : [];
          return { rows: rows as R[] };
        },
        async *streamQuery() { /* unused */ },
      };
    }
  }
  const countDb = () => {
    const drv = new CountDriver();
    const db = new Kysely<any>({ dialect: { createAdapter: () => new MysqlAdapter(), createDriver: () => drv, createIntrospector: (d) => new MysqlIntrospector(d), createQueryCompiler: () => new MysqlQueryCompiler() } });
    return { db, drv };
  };

  it('returns one row per whitelisted (table, refkey), numeric, zero when a pair has no rows', async () => {
    const { auditCounts } = await import('../../src/http/translate.js');
    const { db, drv } = countDb();
    const out = await auditCounts(db, 'ko');
    const pairs = Object.entries(TARGETS).flatMap(([t, ks]) => ks.map((k) => `${t}.${k}`));
    expect(out.map((r) => `${r.table}.${r.refkey}`)).toEqual(pairs);
    expect(out.find((r) => r.table === 'bom_people' && r.refkey === 'name')).toEqual({ table: 'bom_people', refkey: 'name', total: 12, needsRevision: 3, unaudited: 5 });
    expect(out.find((r) => r.table === 'bom_people' && r.refkey === 'title')).toEqual({ table: 'bom_people', refkey: 'title', total: 0, needsRevision: 0, unaudited: 0 });
    // lang and refkeys are bound parameters; people join on slug
    const people = drv.seen.find((q) => /from `bom_people` p/i.test(q.sql))!;
    expect(people.params).toEqual(['ko', 'name', 'title']);
    expect(people.sql).toContain('p.`slug`');
    expect(drv.seen.length).toBe(Object.keys(TARGETS).length);
  });

  it('POST /translate counts needs a login and a supported lang', async () => {
    const a = await app();
    expect((await a.inject({ method: 'POST', url: '/translate', payload: { action: 'counts', lang: 'ko' } })).statusCode).toBe(401);
    expect((await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'counts', lang: "ko' OR 1=1" } })).statusCode).toBe(400);
    const ok = await a.inject({ method: 'POST', url: '/translate', headers: auth, payload: { action: 'counts', lang: 'ko' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().length).toBe(Object.values(TARGETS).flat().length);
  });
});
