import 'dotenv/config';
import { getDb, closeDb } from '../src/data/db.js';
import { reindexVerses, reindexType } from '../src/search/indexer.js';
import { TYPE_CONFIGS } from '../src/search/adapters.js';
import { collectionName, getQdrant } from '../src/search/qdrant.js';

// Reindex the active collection (SEARCH_COLLECTION, default bom_content_v2) with the active embedder.
//   --types=verse,person,place   only these types (default: all)
// Writes only to Qdrant; the database is read-only here. Prints per-type point counts at the end.
const only = process.argv.find((a) => a.startsWith('--types='))?.split('=')[1]?.split(',').filter(Boolean);
const wants = (type: string): boolean => !only || only.includes(type);
//   --shard=1/3      this process takes every 3rd unit (run all 3 in parallel)
//   --skip-existing  do not re-embed points already in the collection
const shardArg = process.argv.find((a) => a.startsWith('--shard='))?.split('=')[1]?.split('/').map(Number);
const shard = shardArg && shardArg.length === 2 ? { index: shardArg[0]!, of: shardArg[1]! } : undefined;
const skipExisting = process.argv.includes('--skip-existing');

async function main() {
  const db = getDb();
  const started = Date.now();
  try {
    if (wants('verse')) {
      const verses = await reindexVerses(db);
      // eslint-disable-next-line no-console
      console.log(`Reindexed ${verses} verses. (${Math.round((Date.now() - started) / 1000)}s)`);
    }
    for (const { cfg, load } of TYPE_CONFIGS) {
      if (!wants(cfg.type)) continue;
      const n = await reindexType(db, cfg, load, 'en', 128, { shard, skipExisting });
      // eslint-disable-next-line no-console
      console.log(`Reindexed ${n} ${cfg.type} points. (${Math.round((Date.now() - started) / 1000)}s)`);
    }
    const q = getQdrant();
    const types = ['verse', 'commentary', 'narration', 'event', 'person', 'place', 'page', 'matter', 'corpus'];
    const counts: Record<string, number> = {};
    for (const type of types) {
      counts[type] = (await q.count(collectionName(), { filter: { must: [{ key: 'type', match: { value: type } }] }, exact: true })).count;
    }
    // eslint-disable-next-line no-console
    console.log(`collection ${collectionName()} per-type points:`, JSON.stringify(counts));
  } finally {
    await closeDb();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
