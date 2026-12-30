/**
 * Mutation auth matrix — every GraphQL mutation must reject an anonymous caller.
 *
 * The mutation list is NOT hand-maintained: it is read from the executable schema
 * (buildSchema(), the same one the server serves). For every Mutation field the test
 * builds a request with minimal valid-shaped arguments for ALL args (so a cheap
 * "missing arg" early-return can't masquerade as an auth check), sends it with NO
 * Authorization header and an UNKNOWN token in any `token` arg, and asserts:
 *
 *   1. the response is a rejection — a GraphQL error that reads as an auth error, or
 *      the resolver's soft-failure shape (null / false / { isSuccess: false });
 *   2. NO write happened — no INSERT/UPDATE/DELETE/... reached the database, no realtime
 *      bus emit/room change, no S3 upload, no analytics forward.
 *
 * Mutations that are legitimately public live in PUBLIC_MUTATIONS with a one-line
 * reason. A new mutation that is neither rejected nor allowlisted FAILS with its name.
 *
 * Positive control: a "rejected and wrote nothing" result only proves auth if the
 * request could otherwise have reached the write. So every non-public mutation is also
 * run AUTHENTICATED against a permissive stub DB (every precondition lookup finds a row)
 * and must perform a write/side effect there. That proves the arguments and fixtures
 * are good enough that, in the anonymous run, the auth gate is what stopped it.
 * When a mutation genuinely can't reach its write with generic fixtures, add it to
 * CONTROL_FIXTURES with the per-mutation tweak it needs.
 *
 * Runs in the unit project: the database is a recording stub (no network, no MySQL).
 * Out of scope: authorization (role) checks — those are tested per domain.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import {
  Kysely,
  MysqlAdapter,
  MysqlIntrospector,
  MysqlQueryCompiler,
  type CompiledQuery,
  type DatabaseConnection,
  type Driver,
  type QueryResult,
} from 'kysely';
import { createYoga } from 'graphql-yoga';
import type * as GraphQL from 'graphql';

// ─── Side-effect recorders (module mocks are hoisted above the imports below) ──
const effects = vi.hoisted(() => [] as string[]);

vi.mock('../../src/realtime/RealtimeBus.js', () => ({
  setIo: () => {},
  getBus: () => ({
    emit: (event: string) => { effects.push(`bus.emit:${event}`); },
    joinRoom: () => { effects.push('bus.joinRoom'); },
    leaveRoom: () => { effects.push('bus.leaveRoom'); },
  }),
}));
vi.mock('../../src/media/s3.js', async (orig) => ({
  ...(await orig<object>()),
  uploadProfileImage: async () => { effects.push('s3.uploadProfileImage'); return 'https://cdn.example/profiles/x.jpg'; },
}));
vi.mock('../../src/media/ping.js', () => ({
  forwardPageview: async () => { effects.push('clicky.forwardPageview'); },
}));

const { buildSchema } = await import('../../src/graphql/schema.js');
const { buildContext } = await import('../../src/graphql/context.js');
const { md5 } = await import('../../src/auth/identity.js');

// Same CommonJS graphql realm the schema libraries use (see schema.snapshot.test.ts).
const gql = createRequire(import.meta.url)('graphql') as typeof GraphQL;

// ─── Identities ──────────────────────────────────────────────────────────────
const ACTOR = 'matrix-actor';
const ACTOR_ID = md5(ACTOR);
const AUTH_TOKEN = 'matrix-valid-session-token-0123456789'; // pragma: allowlist secret
const ANON_TOKEN = 'matrix-unknown-token-0123456789abcdef';

// ─── The allowlist (reviewed) ─────────────────────────────────────────────────
/**
 * Mutations that are intentionally callable without being signed in. Every entry
 * needs a one-line reason. Keep this SHORT — adding to it is a security decision.
 */
const PUBLIC_MUTATIONS: Record<string, string> = {
  _: 'schema placeholder field; no resolver, always null',
  signup: 'creates the account; the caller cannot be signed in yet',
  signout: 'the token arg IS the credential being revoked; an unknown token deletes nothing',
  requestPasswordReset: 'pre-auth recovery; always returns true, rate-limited per IP + account', // pragma: allowlist secret
  requestAccountRecovery: 'pre-auth username reminder; always returns true, rate-limited per IP + account',
  resetPassword: 'the single-use emailed reset token is the credential',
  log: 'reading-progress logging; anonymous readers log under their client token by design',
  shortlink: 'share links are created by anonymous readers too (find-or-create of a public URL)',
  ping: 'analytics pageview beacon (Clicky forward); carries no account state',
};

/** Per-mutation argument overrides, used in BOTH runs (values a validator would otherwise reject). */
const ARG_OVERRIDES: Record<string, Record<string, unknown>> = {
  messengerUpdateMemberRole: { role: 'member' },
  messengerUpdateUserMetadata: { metadata: '{"k":1}' },
  updateEmailPreference: { category: 'reply' },
  messengerConfigureStudyGroup: {
    policy: {
      visibility: 'private', membershipPolicy: 'request', rootPostPolicy: 'members',
      replyPolicy: 'members', reactionPolicy: 'members',
    },
    discussion: null,
  },
  editProfile: { email: 'someone@example.com' },
};

/**
 * Positive-control fixture tweaks: column values / tables that must read as empty so
 * the AUTHENTICATED run can reach its write. Only affects the control run.
 */
const NOT_A_MEMBER_YET = [/`messenger_channel_policy`/, /`messenger_members`/];
const CONTROL_FIXTURES: Record<string, { columns?: Record<string, unknown>; empty?: RegExp[] }> = {
  joinGroup: { empty: NOT_A_MEMBER_YET },
  joinOpenGroup: { empty: NOT_A_MEMBER_YET },
  requestToJoinGroup: { columns: { custom_type: 'public' }, empty: NOT_A_MEMBER_YET },
  processRequest: { columns: { custom_type: 'public' } },
  withdrawRequest: { columns: { custom_type: 'public' } },
  // operator gate reads the roster; addUserToChannel's own existence pre-check must miss
  addBot: { columns: { is_bot: 1, enabled: 1 }, empty: [/^select `state` from `messenger_members`/] },
  removeBot: { columns: { is_bot: 1 } },
  messengerConfigureStudyGroup: { columns: { owner_user_id: ACTOR_ID } },
  // the derived bell feed parses stored JSON; an empty feed still stamps the read
  markNotificationRead: { empty: [/^select/] },
};

// ─── Recording stub database ──────────────────────────────────────────────────

type Mode =
  | { kind: 'anonymous' }
  | { kind: 'authed'; columns: Record<string, unknown>; empty: RegExp[] };

let mode: Mode = { kind: 'anonymous' };
const writes: string[] = [];
const WRITE_SQL = /^\s*(insert|update|delete|replace|alter|create|drop|truncate|rename)\b/i;

const DEFAULT_COLUMNS: Record<string, unknown> = {
  user: ACTOR,
  user_id: ACTOR_ID,
  owner_user_id: 'someone-else-owns-it',
  enabled: 1,
  visibility: 'private',
  membership_policy: 'request',
  root_post_policy: 'members',
  reply_policy: 'members',
  reaction_policy: 'members',
  custom_type: 'open',
  role: 'operator',
  state: 'joined',
  is_bot: 0,
  metadata: '{}',
  data: '{}',
};

/** A row that answers every column: preconditions ("channel exists", "is operator") pass. */
function permissiveRow(columns: Record<string, unknown>): Record<string, unknown> {
  return new Proxy({} as Record<string, unknown>, {
    get(_t, key) {
      if (typeof key !== 'string' || key === 'then' || key === 'toJSON') return undefined;
      if (key in columns) return columns[key];
      if (key.endsWith('_at') || key.endsWith('date')) return new Date();
      return 'stub';
    },
    has: () => true,
  });
}

function respond(query: CompiledQuery): QueryResult<unknown> {
  const text = query.sql;
  if (WRITE_SQL.test(text)) {
    writes.push(text.replace(/\s+/g, ' ').slice(0, 120));
    return { rows: [], numAffectedRows: 1n, insertId: 1n } as QueryResult<unknown>;
  }
  // Credential lookups: an anonymous caller's token never resolves to a user.
  if (/`bom_user_token`/.test(text)) {
    if (mode.kind === 'anonymous') return { rows: [] };
    return {
      rows: [{
        user: ACTOR, name: 'Actor', email: 'actor@example.com', zip: null,
        finished: 0, complete: null, started: null, time: null, pass: 'legacy-md5-hash',
      }],
    };
  }
  if (mode.kind === 'anonymous') return { rows: [permissiveRow(DEFAULT_COLUMNS)] };
  const m = mode;
  if (m.empty.some((re) => re.test(text))) return { rows: [] };
  return { rows: [permissiveRow({ ...DEFAULT_COLUMNS, ...m.columns })] };
}

class StubConnection implements DatabaseConnection {
  async executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
    return respond(query) as QueryResult<R>;
  }
  // eslint-disable-next-line require-yield
  async *streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> {
    throw new Error('streamQuery not supported by the stub db');
  }
}
class StubDriver implements Driver {
  async init() {}
  async acquireConnection() { return new StubConnection(); }
  async beginTransaction() {}
  async commitTransaction() {}
  async rollbackTransaction() {}
  async releaseConnection() {}
  async destroy() {}
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = new Kysely<any>({
  dialect: {
    createAdapter: () => new MysqlAdapter(),
    createDriver: () => new StubDriver(),
    createIntrospector: (k) => new MysqlIntrospector(k),
    createQueryCompiler: () => new MysqlQueryCompiler(),
  },
});

// ─── In-process app (mirrors src/index.ts: Bearer header → buildContext) ─────
const schema = buildSchema();
const yoga = createYoga({
  schema,
  maskedErrors: false,
  logging: false,
  context: async ({ request }: { request: Request }) => {
    const authz = request.headers.get('authorization');
    const bearer = authz?.startsWith('Bearer ') ? authz.slice(7) : undefined;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = await buildContext(db as any, 'en', '203.0.113.7', bearer, 'vitest');
    // Writes must reach the recording driver (runWrite suppresses them under sandbox).
    return { ...ctx, sandbox: false };
  },
});

// ─── Argument synthesis from the schema ───────────────────────────────────────
function sample(type: GraphQL.GraphQLInputType, argName: string, token: string): unknown {
  if (gql.isNonNullType(type)) return sample(type.ofType, argName, token);
  if (gql.isListType(type)) return [sample(type.ofType, argName, token)];
  if (gql.isEnumType(type)) return type.getValues()[0]!.value;
  if (gql.isInputObjectType(type)) {
    return Object.fromEntries(Object.values(type.getFields()).map((f) => [f.name, sample(f.type, f.name, token)]));
  }
  switch ((type as GraphQL.GraphQLScalarType).name) {
    case 'Boolean': return true;
    case 'Int': return 1;
    case 'Float': return 1;
    case 'JSON': return {};
    default:
      if (argName === 'token') return token;
      if (/^(userId|user_id)$/.test(argName)) return ACTOR_ID; // the targeted (victim) user
      if (/^(userIds|operatorIds)$/.test(argName)) return ACTOR_ID;
      if (argName === 'email') return 'someone@example.com';
      return `stub-${argName}`;
  }
}

function buildRequest(field: GraphQL.GraphQLField<unknown, unknown>, token: string) {
  const overrides = ARG_OVERRIDES[field.name] ?? {};
  const vars: Record<string, unknown> = {};
  const defs: string[] = [];
  const pass: string[] = [];
  field.args.forEach((arg, i) => {
    const v = `v${i}`;
    defs.push(`$${v}: ${String(arg.type)}`);
    pass.push(`${arg.name}: $${v}`);
    vars[v] = arg.name in overrides ? overrides[arg.name] : sample(arg.type, arg.name, token);
  });
  const named = gql.getNamedType(field.type);
  // Select the object's scalar fields (isSuccess, msg, ...) so a soft failure is visible.
  const leaves = gql.isObjectType(named)
    ? Object.values(named.getFields())
      .filter((f) => !f.args.length && gql.isLeafType(gql.getNamedType(f.type)))
      .map((f) => f.name)
    : [];
  const selection = gql.isLeafType(named) ? '' : ` { __typename ${leaves.join(' ')} }`;
  const query = `mutation${defs.length ? `(${defs.join(', ')})` : ''} { ${field.name}${pass.length ? `(${pass.join(', ')})` : ''}${selection} }`;
  return { query, variables: vars };
}

interface GqlResponse {
  data?: Record<string, unknown> | null;
  errors?: Array<{ message: string; path?: string[]; extensions?: { code?: string } }>;
}

async function run(field: GraphQL.GraphQLField<unknown, unknown>, authed: boolean) {
  writes.length = 0;
  effects.length = 0;
  const { query, variables } = buildRequest(field, authed ? AUTH_TOKEN : ANON_TOKEN); // pragma: allowlist secret
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
  if (authed) headers['authorization'] = `Bearer ${AUTH_TOKEN}`;
  const res = await yoga.fetch('http://localhost/graphql', { method: 'POST', headers, body: JSON.stringify({ query, variables }) });
  const json = (await res.json()) as GqlResponse;
  // Let fire-and-forget work (notification pushes, beacons) land before we look.
  await new Promise((r) => setTimeout(r, 25));
  return { status: res.status, json, writes: [...writes], effects: [...effects], query };
}

const AUTH_ERROR = /auth|token|unauthori[sz]ed|sign ?in|log ?in|not authenticated/i;

/** Does the response for `name` carry an explicit auth refusal (error or msg)? */
function authSignal(name: string, json: GqlResponse): boolean {
  const errs = (json.errors ?? []).filter((e) => e.path?.[0] === name);
  if (errs.some((e) => AUTH_ERROR.test(e.message) || /UNAUTH/.test(e.extensions?.code ?? ''))) return true;
  const value = json.data?.[name] as Record<string, unknown> | null | undefined;
  return !!value && typeof value === 'object' && typeof value['msg'] === 'string' && AUTH_ERROR.test(value['msg']);
}

/** Classify an anonymous response: null = rejected (good), string = why it was NOT rejected. */
function notRejectedReason(name: string, r: Awaited<ReturnType<typeof run>>): string | null {
  if (r.status !== 200) return `HTTP ${r.status} (request shape invalid?): ${JSON.stringify(r.json.errors ?? r.json)}`;
  const errs = r.json.errors ?? [];
  const mine = errs.filter((e) => e.path?.[0] === name);
  if (errs.length && !mine.length) return `request-level error (fix the fixture): ${errs.map((e) => e.message).join('; ')}`;
  if (r.writes.length || r.effects.length) {
    return `performed writes/side effects: ${[...r.writes, ...r.effects].join(' | ')}`;
  }
  if (mine.length) {
    const authish = mine.every((e) => AUTH_ERROR.test(e.message) || /UNAUTH/.test(e.extensions?.code ?? ''));
    return authish ? null : `errored for a non-auth reason: ${mine.map((e) => e.message).join('; ')}`;
  }
  const value = r.json.data?.[name];
  if (value === null || value === undefined || value === false) return null;
  if (typeof value === 'object' && (value as Record<string, unknown>)['isSuccess'] === false) return null;
  return `returned a success-shaped result: ${JSON.stringify(value)}`;
}

// ─── The matrix ───────────────────────────────────────────────────────────────
const mutationFields = Object.values(schema.getMutationType()!.getFields());
const guarded = mutationFields.filter((f) => !(f.name in PUBLIC_MUTATIONS));

afterEach(() => { mode = { kind: 'anonymous' }; });

describe('mutation auth matrix', () => {
  beforeAll(() => {
    // Sanity: the schema really was introspected.
    expect(mutationFields.length).toBeGreaterThan(30);
  });

  it('every PUBLIC_MUTATIONS entry is a real mutation with a reason (no stale allowlist)', () => {
    const names = new Set(mutationFields.map((f) => f.name));
    for (const [name, reason] of Object.entries(PUBLIC_MUTATIONS)) {
      expect(names.has(name), `PUBLIC_MUTATIONS lists '${name}', which is not in the schema`).toBe(true);
      expect(reason.trim().length, `PUBLIC_MUTATIONS['${name}'] needs a reason`).toBeGreaterThan(10);
    }
  });

  it.each(guarded.map((f) => [f.name, f] as const))('%s rejects an anonymous caller and writes nothing', async (name, field) => {
    mode = { kind: 'anonymous' };
    const r = await run(field, false);
    const reason = notRejectedReason(name, r);
    expect(
      reason,
      `Mutation '${name}' is reachable anonymously — ${reason}. Require auth in the resolver ` +
        `(like its siblings) or, if it is genuinely public, add it to PUBLIC_MUTATIONS with a reason.\n${r.query}`,
    ).toBeNull();
  });

  it.each(guarded.map((f) => [f.name, f] as const))('%s positive control: an authenticated caller gets past the auth gate', async (name, field) => {
    const anon = await run(field, false);
    const fx = CONTROL_FIXTURES[name] ?? {};
    mode = { kind: 'authed', columns: fx.columns ?? {}, empty: fx.empty ?? [] };
    const authed = await run(field, true);
    // Proof A: with a principal the same request reaches a write / side effect.
    const wrote = authed.writes.length + authed.effects.length > 0;
    // Proof B (when generic fixtures can't reach the write, e.g. reading-plan generation):
    // anonymous is refused with an explicit auth signal, authenticated fails for something else.
    const passedGate = authSignal(name, anon.json) && !authSignal(name, authed.json);
    expect(
      wrote || passedGate,
      `Authenticated '${name}' neither wrote nor got past an explicit auth refusal with the generic ` +
        `fixtures, so the anonymous check cannot prove the auth gate is what stops it. Add a ` +
        `CONTROL_FIXTURES entry. anon=${JSON.stringify(anon.json)} authed=${JSON.stringify(authed.json)}\n${authed.query}`,
    ).toBe(true);
  });
});
