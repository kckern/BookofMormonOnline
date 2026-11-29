import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  BGE_QUERY_PREFIX,
  embedDocumentsLocal,
  embedQueryLocal,
  LocalEmbedderUnavailable,
  setLocalExtractorLoader,
} from '../../src/search/localEmbed.js';
import { embedBatch, embedOne } from '../../src/search/embed.js';

// A fake extractor: the vector encodes the input length so order and prefixing are observable.
const calls: (string | string[])[] = [];
const fake = async (input: string | string[]) => {
  calls.push(input);
  const list = Array.isArray(input) ? input : [input];
  return { tolist: () => list.map((t) => [t.length, 0, 1]) };
};

afterEach(() => {
  setLocalExtractorLoader(null);
  calls.length = 0;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('local embedder', () => {
  test('a query gets the bge retrieval prefix; documents do not', async () => {
    setLocalExtractorLoader(async () => fake as never);
    const q = await embedQueryLocal('faith');
    expect(calls[0]).toBe(BGE_QUERY_PREFIX + 'faith');
    expect(q).toEqual([(BGE_QUERY_PREFIX + 'faith').length, 0, 1]);

    calls.length = 0;
    await embedDocumentsLocal(['abc']);
    expect(calls[0]).toEqual(['abc']);
  });

  test('documents are embedded in order, across batches', async () => {
    setLocalExtractorLoader(async () => fake as never);
    const texts = Array.from({ length: 70 }, (_, i) => 'x'.repeat(i + 1));
    const out = await embedDocumentsLocal(texts);
    expect(out).toHaveLength(70);
    expect(out.map((v) => v[0])).toEqual(texts.map((t) => t.length));
    expect(calls.length).toBeGreaterThan(1); // batched, not one giant call
  });

  test('empty input returns empty without loading the model', async () => {
    const loader = vi.fn();
    setLocalExtractorLoader(loader as never);
    expect(await embedDocumentsLocal([])).toEqual([]);
    expect(loader).not.toHaveBeenCalled();
  });

  test('a model that cannot load fails open: throws LocalEmbedderUnavailable, logs once, never retries', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loader = vi.fn().mockRejectedValue(new Error('no model files'));
    setLocalExtractorLoader(loader as never);
    await expect(embedQueryLocal('a')).rejects.toBeInstanceOf(LocalEmbedderUnavailable);
    await expect(embedQueryLocal('b')).rejects.toBeInstanceOf(LocalEmbedderUnavailable);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('embed.ts provider dispatch', () => {
  test('by default (local provider) queries and documents use the local model', async () => {
    setLocalExtractorLoader(async () => fake as never);
    expect((await embedOne('hope'))[0]).toBe((BGE_QUERY_PREFIX + 'hope').length);
    expect(await embedBatch(['aa', 'bbb'])).toEqual([[2, 0, 1], [3, 0, 1]]);
  });

  test('an explicitly passed model still wins (tests and the legacy OpenAI path)', async () => {
    const model = {
      specificationVersion: 'v3', provider: 'm', modelId: 'm', maxEmbeddingsPerCall: 10, supportsParallelCalls: false,
      doEmbed: async ({ values }: { values: string[] }) => ({ embeddings: values.map(() => [9, 9, 9]), usage: { tokens: 1 } }),
    };
    expect(await embedOne('x', model as never)).toEqual([9, 9, 9]);
  });
});
