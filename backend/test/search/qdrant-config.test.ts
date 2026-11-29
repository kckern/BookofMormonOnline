import { afterEach, describe, expect, test, vi } from 'vitest';
import { collectionName, denseSize, ensureCollection } from '../../src/search/qdrant.js';

afterEach(() => vi.unstubAllEnvs());

function fakeClient(existing: string[] = []) {
  const created: { name: string; body: any }[] = [];
  const indexes: string[] = [];
  return {
    created, indexes,
    client: {
      getCollections: async () => ({ collections: existing.map((name) => ({ name })) }),
      createCollection: async (name: string, body: any) => { created.push({ name, body }); },
      createPayloadIndex: async (_n: string, b: { field_name: string }) => { indexes.push(b.field_name); },
    } as never,
  };
}

describe('collection name and vector size come from config', () => {
  test('defaults to the self-hosted v2 index', () => {
    expect(collectionName()).toBe('bom_content_v2');
    expect(denseSize()).toBe(384);
  });
  test('the legacy OpenAI provider keeps the 1536-d collection', () => {
    vi.stubEnv('SEARCH_EMBED_PROVIDER', 'openai');
    expect(collectionName()).toBe('bom_content');
    expect(denseSize()).toBe(1536);
  });
});

describe('ensureCollection', () => {
  test('creates a small-box collection: 384-d cosine, on-disk vectors, int8 quantization in RAM', async () => {
    const f = fakeClient();
    await ensureCollection(f.client);
    expect(f.created).toHaveLength(1);
    expect(f.created[0]!.name).toBe('bom_content_v2');
    expect(f.created[0]!.body.vectors.dense).toEqual({ size: 384, distance: 'Cosine', on_disk: true });
    expect(f.created[0]!.body.quantization_config).toEqual({ scalar: { type: 'int8', always_ram: true } });
    expect(f.created[0]!.body.sparse_vectors).toEqual({ keywords: {} });
  });

  test('does not recreate an existing collection but still ensures the payload indexes', async () => {
    const f = fakeClient(['bom_content_v2']);
    await ensureCollection(f.client);
    expect(f.created).toHaveLength(0);
    expect(f.indexes).toEqual(['type', 'lang', 'version', 'corpus_id', 'rights_class']);
  });
});
