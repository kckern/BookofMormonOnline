/**
 * Rename the "Community" label to "Discussions" at its single source (bom_label), 2026-11-29.
 * Covers both keys the UI reads (`menu_community`: tab/menu, `community`: tile/page title).
 * English becomes "Discussions"; every other language takes the already-approved translation of the
 * existing `discussion` label, so no new copy is invented here (plural forms are a translator follow-up).
 * Idempotent; dry by default. Needs the admin DML login (bom_app is not used).
 */
import mysql from 'mysql2/promise';

const KEYS = ['menu_community', 'community'];
const EN = 'Discussions';
const apply = process.argv.includes('--apply');
const required = (key) => process.env[key] || (() => { throw new Error(`${key} required`); })();
const db = await mysql.createConnection({
  host: required('MYSQL_HOST'), port: Number(process.env.MYSQL_PORT || 3306),
  user: required('MYSQL_USER'), password: required('MYSQL_PASSWORD'), // pragma: allowlist secret
  database: process.env.MYSQL_DB || 'bom_prd',
});
try {
  const [[src]] = await db.query("SELECT guid FROM bom_label WHERE label_id='discussion'");
  const [srcTr] = await db.query("SELECT lang,value FROM bom_translation WHERE guid=? AND refkey='label_text'", [src.guid]);
  console.log(`${srcTr.length} translations from 'discussion':`, srcTr.map((t) => t.lang).join(','));
  if (!apply) { console.log(`DRY RUN: would set ${KEYS.join(', ')} to "${EN}" + those translations. Pass --apply`); process.exit(0); }
  await db.beginTransaction();
  for (const key of KEYS) {
    const [[row]] = await db.query('SELECT guid FROM bom_label WHERE label_id=?', [key]);
    await db.query('UPDATE bom_label SET label_text=? WHERE guid=?', [EN, row.guid]);
    await db.query("DELETE FROM bom_translation WHERE guid=? AND refkey='label_text'", [row.guid]);
    for (const t of srcTr) {
      await db.query(`INSERT INTO bom_translation (guid,lang,refkey,value,contributor,auditor,time)
        VALUES (?,?,'label_text',?,'migration:community-to-discussions','',NOW())`, [row.guid, t.lang, t.value]);
    }
  }
  await db.commit();
  console.log(`APPLIED ${KEYS.length} label(s)`);
} catch (error) {
  await db.rollback().catch(() => {});
  throw error;
} finally {
  await db.end();
}
