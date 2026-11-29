/**
 * Seed the bell's "+N more" label (notification guardrails, 2026-11-28) with a
 * Korean overlay. Idempotent; dry by default. Needs a DDL-free DML login with
 * INSERT on bom_label / bom_translation (the admin login; bom_app is not used).
 */
import crypto from 'node:crypto';
import mysql from 'mysql2/promise';

const copy = {
  notifications_more: ['+$1 more', '+$1개 더 보기'],
};
const apply = process.argv.includes('--apply');
if (!apply) {
  console.log(JSON.stringify(copy, null, 2));
  console.log('DRY RUN: pass --apply');
  process.exit(0);
}
const required = (key) => process.env[key] || (() => { throw new Error(`${key} required`); })();
const db = await mysql.createConnection({
  host: required('MYSQL_HOST'), port: Number(process.env.MYSQL_PORT || 3306),
  user: required('MYSQL_USER'), password: required('MYSQL_PASSWORD'), // pragma: allowlist secret
  database: process.env.MYSQL_DB || 'bom_prd',
});
try {
  await db.beginTransaction();
  for (const [key, [en, ko]] of Object.entries(copy)) {
    const guid = crypto.createHash('sha256').update(`notification-label:${key}`).digest('hex').slice(0, 13);
    await db.query(`INSERT INTO bom_label (guid,label_id,label_text,type) VALUES (?,?,?,'notification')
      ON DUPLICATE KEY UPDATE label_text=VALUES(label_text)`, [guid, key, en]);
    const [[label]] = await db.query('SELECT guid FROM bom_label WHERE label_id=?', [key]);
    // bom_translation has no unique key: replace rather than upsert.
    await db.query(`DELETE FROM bom_translation WHERE guid=? AND lang='ko' AND refkey='label_text'`, [label.guid]);
    await db.query(`INSERT INTO bom_translation (guid,lang,refkey,value,contributor,auditor,time)
      VALUES (?,'ko','label_text',?,'migration:notifications-more-label','',NOW())`, [label.guid, ko]);
  }
  await db.commit();
  console.log(`APPLIED ${Object.keys(copy).length} English/Korean notification label(s)`);
} catch (error) {
  await db.rollback();
  throw error;
} finally { await db.end(); }
