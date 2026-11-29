// Soak check for the content-model migration (docs/superpowers/plans/2026-09-03-post-content-model-redesign.md).
// READ-ONLY. For posts created since --since, verify that content_refs agrees with the legacy
// columns it replaces, so dropping link_*/messenger_highlights is safe. Exit 1 on any mismatch.
//
//   npx tsx scripts/verify-content-refs-parity.ts [--since=2026-11-29] [--all]
//
// Prints counts and message ids only, never message text.
import { legacyRefToVerseIds, legacyToContentRefs, type Reference } from '../src/messaging/contentRefs.js';

const arg = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];

// Compare references by meaning: key order, null vs missing and '' vs missing are not differences.
const norm = (r: Reference): string => {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r).sort(([a], [b]) => a.localeCompare(b))) {
    if (v === null || v === undefined || v === '') continue;
    o[k] = k === 'id' || k === 'ordinal' ? String(v) : v;
  }
  return JSON.stringify(o);
};
const stable = (refs: Reference[]): string => JSON.stringify(refs.map(norm).sort());

async function main(): Promise<void> {
  const { getDb } = await import('../src/data/db.js');
  const db = getDb();
  const since = process.argv.includes('--all') ? new Date(0) : new Date(arg('since') ?? '2026-11-29T00:00:00Z');

  const rows = await db
    .selectFrom('messenger_messages')
    .select(['message_id', 'custom_type', 'message', 'link_type', 'link_target', 'link_aux', 'anchor', 'content_refs'])
    .where('message_type', '=', 'MESG')
    .where((eb) => eb.or([eb('is_deleted', 'is', null), eb('is_deleted', '=', 0)]))
    .where('created_at', '>=', since)
    .execute();
  const hl = await db.selectFrom('messenger_highlights').select(['message_id', 'text', 'ordinal']).orderBy('ordinal').execute();
  const highlightsOf = new Map<string, string[]>();
  for (const h of hl) (highlightsOf.get(h.message_id) ?? highlightsOf.set(h.message_id, []).get(h.message_id)!).push(h.text);

  const stats = { checked: 0, legacyShaped: 0, missingRefs: 0, mismatch: 0, botOrPlain: 0 };
  const bad: { id: string; kind: string }[] = [];
  for (const m of rows) {
    stats.checked++;
    const highlights = highlightsOf.get(m.message_id) ?? [];
    const hasLegacy = !!(m.link_type && m.link_type !== '') || highlights.length > 0;
    if (!hasLegacy) { stats.botOrPlain++; continue; } // nothing legacy to agree with
    stats.legacyShaped++;
    const derived = await legacyToContentRefs(
      { customType: m.custom_type, message: m.message, link: { type: m.link_type, target: m.link_target, aux: m.link_aux }, highlights },
      (slug, ordinal) => legacyRefToVerseIds(db, slug, ordinal),
    );
    const raw = m.content_refs;
    const stored = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Reference[] | null;
    if (!stored || !stored.length) { stats.missingRefs++; bad.push({ id: m.message_id, kind: 'missing-content_refs' }); continue; }
    if (stable(stored) !== stable(derived.references)) { stats.mismatch++; bad.push({ id: m.message_id, kind: 'refs-differ-from-legacy' }); }
  }
  console.log(JSON.stringify({ since: since.toISOString(), ...stats }));
  for (const b of bad.slice(0, 20)) console.log(`  ${b.kind} ${b.id}`);
  await db.destroy();
  process.exit(stats.missingRefs || stats.mismatch ? 1 : 0);
}
main().catch((e) => { console.error('parity check failed:', e instanceof Error ? e.message : e); process.exit(2); });
