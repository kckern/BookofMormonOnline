import { sql, type Kysely } from 'kysely';

/**
 * Can the connected MySQL user write? Reads its grants instead of attempting a write, so it is
 * safe against any database. Integration tests that insert/delete rows use this to skip cleanly
 * on the dev host, whose user (bom_dev_ro) is read-only by design, instead of failing with
 * "INSERT command denied".
 */
export async function dbCanWrite(db: Kysely<any>): Promise<boolean> {
  try {
    const rows = (await sql<Record<string, string>>`SHOW GRANTS FOR CURRENT_USER()`.execute(db)).rows;
    return rows.some((r) => {
      const grant = String(Object.values(r)[0] ?? '');
      const privileges = grant.split(/\sON\s/i)[0] ?? '';
      return /ALL PRIVILEGES|\bINSERT\b/i.test(privileges);
    });
  } catch {
    return false;
  }
}
