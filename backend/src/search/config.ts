/** Search/RAG configuration, read from env once per call. */
export interface SearchConfig {
  backend: 'qdrant' | 'like';
  qdrantUrl: string;
  qdrantApiKey: string | undefined;
  /** OpenAI model name, used only when embedProvider is 'openai'. */
  embedModel: string;
  /** 'local' = the self-hosted in-process model (default); 'openai' = the legacy API embedder. */
  embedProvider: 'local' | 'openai';
  /** Dense vector size; must match the collection. 384 = bge-small, 1536 = text-embedding-3-small. */
  embedDim: number;
  /** Qdrant collection. The 384-d v2 index coexists with the legacy 1536-d one during the switch. */
  collection: string;
}

export function getSearchConfig(): SearchConfig {
  const raw = process.env['SEARCH_BACKEND'];
  const backend = raw === 'qdrant' ? 'qdrant' : 'like';
  const embedProvider = process.env['SEARCH_EMBED_PROVIDER'] === 'openai' ? 'openai' : 'local';
  const dim = Number(process.env['SEARCH_EMBED_DIM']);
  const embedDim = Number.isInteger(dim) && dim > 0 ? dim : embedProvider === 'openai' ? 1536 : 384;
  return {
    backend,
    qdrantUrl: process.env['QDRANT_URL'] || 'http://127.0.0.1:6333',
    qdrantApiKey: process.env['QDRANT_API_KEY'] || undefined,
    embedModel: process.env['SEARCH_EMBED_MODEL'] || 'text-embedding-3-small',
    embedProvider,
    embedDim,
    collection: process.env['SEARCH_COLLECTION'] || (embedProvider === 'openai' ? 'bom_content' : 'bom_content_v2'),
  };
}
