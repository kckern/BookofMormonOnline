import { embed, embedMany } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { getSearchConfig } from './config.js';
import { embedDocumentsLocal, embedQueryLocal } from './localEmbed.js';

/** Default embedding model from config. Passed explicitly in tests for mocking. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function defaultEmbedModel(): any {
  const apiKey = process.env['OPENAI_EMBED_API_KEY'];
  if (!apiKey) throw new Error('OPENAI_EMBED_API_KEY is required for semantic search');
  return createOpenAI({ apiKey }).textEmbeddingModel(getSearchConfig().embedModel);
}

/**
 * Embed a single string → vector. Without an explicit model this follows SEARCH_EMBED_PROVIDER:
 * the self-hosted local model by default, or OpenAI. A passed model (tests) always wins.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function embedOne(value: string, model?: any): Promise<number[]> {
  if (!model && getSearchConfig().embedProvider === 'local') return embedQueryLocal(value);
  const { embedding } = await embed({ model: model ?? defaultEmbedModel(), value });
  return embedding;
}

/** Embed many strings → vectors (order preserved). Empty in → empty out. Documents, not queries. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function embedBatch(values: string[], model?: any): Promise<number[][]> {
  if (!values.length) return [];
  if (!model && getSearchConfig().embedProvider === 'local') return embedDocumentsLocal(values);
  const { embeddings } = await embedMany({ model: model ?? defaultEmbedModel(), values });
  return embeddings;
}
