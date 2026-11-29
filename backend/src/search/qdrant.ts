import { QdrantClient } from '@qdrant/js-client-rest';
import { getSearchConfig } from './config.js';

/** Active collection and vector size, from config (see SearchConfig): the 384-d self-hosted v2 index by default. */
export const collectionName = (): string => getSearchConfig().collection;
export const denseSize = (): number => getSearchConfig().embedDim;

let client: QdrantClient | null = null;
export function getQdrant(): QdrantClient {
  if (client) return client;
  const cfg = getSearchConfig();
  client = new QdrantClient({ url: cfg.qdrantUrl, apiKey: cfg.qdrantApiKey });
  return client;
}

/** Create the collection (named dense + sparse vectors) and payload indexes if absent. Idempotent. */
export async function ensureCollection(q: QdrantClient = getQdrant()): Promise<void> {
  const COLLECTION = collectionName();
  const existing = await q.getCollections();
  if (!existing.collections.some((c) => c.name === COLLECTION)) {
    await q.createCollection(COLLECTION, {
      // Sized for a small box: full-precision vectors stay on disk, only the int8 copy is in RAM.
      vectors: { dense: { size: denseSize(), distance: 'Cosine', on_disk: true } },
      sparse_vectors: { keywords: {} },
      quantization_config: { scalar: { type: 'int8', always_ram: true } },
    });
  }
  // Keep indexes additive for existing collections as new content types gain
  // filter dimensions. Qdrant treats repeated index creation as idempotent.
  for (const field of ['type', 'lang', 'version', 'corpus_id', 'rights_class'] as const) {
    try {
      await q.createPayloadIndex(COLLECTION, { field_name: field, field_schema: 'keyword' });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/already exists|already indexed/i.test(message)) throw error;
    }
  }
}

/** True if the configured Qdrant answers within the timeout. */
export async function qdrantReachable(timeoutMs = 1500): Promise<boolean> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => {
    timerId = setTimeout(() => rej(new Error('timeout')), timeoutMs);
  });
  try {
    await Promise.race([getQdrant().getCollections(), timeout]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timerId);
  }
}
