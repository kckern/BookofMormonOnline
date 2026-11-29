import { describe, expect, test, beforeEach, afterEach } from 'vitest';
import { getSearchConfig } from '../../src/search/config.js';

const KEYS = ['SEARCH_BACKEND', 'QDRANT_URL', 'QDRANT_API_KEY', 'SEARCH_EMBED_MODEL', 'SEARCH_EMBED_PROVIDER', 'SEARCH_EMBED_DIM', 'SEARCH_COLLECTION'];
let saved: Record<string, string | undefined>;
beforeEach(() => { saved = {}; for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; } });
afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

describe('getSearchConfig', () => {
  test('defaults: backend=like, default url + model, no key', () => {
    const c = getSearchConfig();
    expect(c.backend).toBe('like');
    expect(c.qdrantUrl).toBe('http://127.0.0.1:6333');
    expect(c.embedModel).toBe('text-embedding-3-small');
    expect(c.qdrantApiKey).toBeUndefined();
  });

  test('reads overrides from env', () => {
    process.env.SEARCH_BACKEND = 'qdrant';
    process.env.QDRANT_URL = 'http://qdrant:6333';
    process.env.QDRANT_API_KEY = 'secret';
    process.env.SEARCH_EMBED_MODEL = 'text-embedding-3-large';
    const c = getSearchConfig();
    expect(c).toMatchObject({ backend: 'qdrant', qdrantUrl: 'http://qdrant:6333', qdrantApiKey: 'secret', embedModel: 'text-embedding-3-large' });
  });

  test('unknown SEARCH_BACKEND falls back to like', () => {
    process.env.SEARCH_BACKEND = 'bogus';
    expect(getSearchConfig().backend).toBe('like');
  });
});

describe('getSearchConfig: embedder provider, dimension and collection', () => {
  test('defaults to the self-hosted embedder: 384-d, collection bom_content_v2', () => {
    const c = getSearchConfig();
    expect(c.embedProvider).toBe('local');
    expect(c.embedDim).toBe(384);
    expect(c.collection).toBe('bom_content_v2');
  });

  test('provider=openai restores the legacy 1536-d collection unless overridden', () => {
    process.env.SEARCH_EMBED_PROVIDER = 'openai';
    const c = getSearchConfig();
    expect(c.embedProvider).toBe('openai');
    expect(c.embedDim).toBe(1536);
    expect(c.collection).toBe('bom_content');
  });

  test('dimension and collection can be set explicitly', () => {
    process.env.SEARCH_EMBED_DIM = '512';
    process.env.SEARCH_COLLECTION = 'bom_content_test';
    const c = getSearchConfig();
    expect(c.embedDim).toBe(512);
    expect(c.collection).toBe('bom_content_test');
  });

  test('an unknown provider or a bad dimension falls back to the defaults', () => {
    process.env.SEARCH_EMBED_PROVIDER = 'bogus';
    process.env.SEARCH_EMBED_DIM = 'abc';
    const c = getSearchConfig();
    expect(c.embedProvider).toBe('local');
    expect(c.embedDim).toBe(384);
  });
});
