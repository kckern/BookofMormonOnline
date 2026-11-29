// Self-hosted query/document embedder: bge-small-en-v1.5 (int8 ONNX, 384-d) run in-process via
// @huggingface/transformers. It is imported dynamically and is NOT in package.json yet (it ships
// with the slim-base image, see docs/plans/2026-11-28-semantic-search-self-hosted.md), so a
// missing package or model file must fail open: the caller falls back to keyword search.
import path from 'node:path';

/** bge models embed QUERIES with this prefix; documents are embedded without it. */
export const BGE_QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';

const MODEL_ID = 'Xenova/bge-small-en-v1.5';
const DOC_BATCH = 32;

type Extractor = (
  input: string | string[],
  opts: { pooling: 'cls'; normalize: boolean },
) => Promise<{ tolist(): number[][] }>;

export class LocalEmbedderUnavailable extends Error {
  constructor(cause?: unknown) {
    super(`local embedder unavailable${cause instanceof Error ? `: ${cause.message}` : ''}`);
    this.name = 'LocalEmbedderUnavailable';
  }
}

async function defaultLoader(): Promise<Extractor> {
  // A variable specifier keeps the compiler and bundlers from resolving a package that
  // is intentionally absent from package.json until the slim-base image lands.
  const spec = '@huggingface/transformers';
  const tf = await import(/* @vite-ignore */ spec);
  tf.env.allowRemoteModels = false; // prod never fetches from Hugging Face
  tf.env.localModelPath = process.env['SEARCH_MODEL_DIR'] || path.resolve(process.cwd(), 'models');
  // One intra-op thread by default so a burst of searches cannot starve Next/CRA on a 2-vCPU box.
  // The one-time reindex on the homeserver raises it (SEARCH_EMBED_THREADS=8).
  const threads = Number(process.env['SEARCH_EMBED_THREADS']);
  return (await tf.pipeline('feature-extraction', MODEL_ID, {
    dtype: 'q8',
    device: 'cpu',
    session_options: { intraOpNumThreads: Number.isInteger(threads) && threads > 0 ? threads : 1 },
  })) as Extractor;
}

let loader: () => Promise<Extractor> = defaultLoader;
let extractor: Promise<Extractor> | null = null;
let failure: LocalEmbedderUnavailable | null = null;

/** Test seam: replace (or with null restore) the model loader and forget any loaded state. */
export function setLocalExtractorLoader(fn: (() => Promise<Extractor>) | null): void {
  loader = fn ?? defaultLoader;
  extractor = null;
  failure = null;
}

async function load(): Promise<Extractor> {
  if (failure) throw failure;
  extractor ??= loader();
  try {
    return await extractor;
  } catch (err) {
    if (!failure) {
      failure = new LocalEmbedderUnavailable(err);
      // eslint-disable-next-line no-console
      console.warn(JSON.stringify({ component: 'search', event: 'local_embedder.unavailable', error: failure.message }));
    }
    throw failure;
  }
}

/** Embed one search query (with the bge retrieval prefix). */
export async function embedQueryLocal(query: string): Promise<number[]> {
  const ex = await load();
  const out = await ex(BGE_QUERY_PREFIX + query, { pooling: 'cls', normalize: true });
  return out.tolist()[0]!;
}

/** Embed documents (no prefix), in input order, in modest batches. */
export async function embedDocumentsLocal(texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];
  const ex = await load();
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += DOC_BATCH) {
    const out = await ex(texts.slice(i, i + DOC_BATCH), { pooling: 'cls', normalize: true });
    vectors.push(...out.tolist());
  }
  return vectors;
}
