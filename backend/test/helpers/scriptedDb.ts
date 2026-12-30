import {
  Kysely,
  MysqlAdapter,
  MysqlIntrospector,
  MysqlQueryCompiler,
  type CompiledQuery,
  type DatabaseConnection,
  type QueryResult,
} from 'kysely';

/**
 * A recording, scripted Kysely<any> for unit tests: no network, no MySQL. Every
 * compiled query is recorded; `respond` decides the rows (default: none). Writes
 * report one affected row unless `respond` says otherwise.
 */
export interface ScriptedDb {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: Kysely<any>;
  queries: CompiledQuery[];
  writes: () => string[];
}

const WRITE_SQL = /^\s*(insert|update|delete|replace)\b/i;

export function scriptedDb(
  respond: (sql: string, params: readonly unknown[]) => Record<string, unknown>[] | QueryResult<unknown> | undefined = () => undefined,
): ScriptedDb {
  const queries: CompiledQuery[] = [];
  class Conn implements DatabaseConnection {
    async executeQuery<R>(q: CompiledQuery): Promise<QueryResult<R>> {
      queries.push(q);
      const r = respond(q.sql, q.parameters);
      if (r && !Array.isArray(r)) return r as QueryResult<R>;
      if (WRITE_SQL.test(q.sql)) return { rows: [], numAffectedRows: 1n, insertId: 1n } as QueryResult<R>;
      return { rows: (r ?? []) as R[] };
    }
    // eslint-disable-next-line require-yield
    async *streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> {
      throw new Error('not supported');
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = new Kysely<any>({
    dialect: {
      createAdapter: () => new MysqlAdapter(),
      createDriver: () => ({
        init: async () => {},
        acquireConnection: async () => new Conn(),
        beginTransaction: async () => {},
        commitTransaction: async () => {},
        rollbackTransaction: async () => {},
        releaseConnection: async () => {},
        destroy: async () => {},
      }),
      createIntrospector: (k) => new MysqlIntrospector(k),
      createQueryCompiler: () => new MysqlQueryCompiler(),
    },
  });
  return { db, queries, writes: () => queries.map((q) => q.sql).filter((s) => WRITE_SQL.test(s)) };
}
