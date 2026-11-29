// Guards for the semantic (embedding + Qdrant) search tier: a kill switch, a hard
// timeout so a hung vendor can never hang a search, an in-process embed budget
// breaker, and a small TTL cache. All in-process: prod runs one backend process and
// no Redis, and the keyword tier is the fallback for every failure here.

/** Kill switch. Off unless SEARCH_SEMANTIC_ENABLED is exactly 1 or true. */
export function semanticEnabled(): boolean {
  const v = process.env['SEARCH_SEMANTIC_ENABLED'];
  return v === '1' || v === 'true';
}

export class SemanticDisabledError extends Error {
  constructor() { super('semantic search is disabled'); this.name = 'SemanticDisabledError'; }
}

export class SemanticBudgetError extends Error {
  constructor() { super('semantic embed budget exhausted'); this.name = 'SemanticBudgetError'; }
}

/** Reject if `work` has not settled within `ms`. The work itself is not cancelled. */
export function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export interface Budget { take(units?: number): boolean }

/**
 * Fixed-window hourly + daily counters. A refused request is not charged, so a
 * burst of refusals does not extend the lockout.
 */
export function createBudget(opts: { hourly: number; daily: number; now?: () => number }): Budget {
  const now = opts.now ?? Date.now;
  let hourStart = now();
  let dayStart = hourStart;
  let hourUsed = 0;
  let dayUsed = 0;
  return {
    take(units = 1) {
      const t = now();
      if (t - hourStart >= HOUR) { hourStart = t; hourUsed = 0; }
      if (t - dayStart >= DAY) { dayStart = t; dayUsed = 0; }
      if (hourUsed + units > opts.hourly || dayUsed + units > opts.daily) return false;
      hourUsed += units;
      dayUsed += units;
      return true;
    },
  };
}

/** Insertion-ordered TTL cache with a size cap (oldest evicted first). */
export class TtlCache<V> {
  private readonly map = new Map<string, { value: V; at: number }>();
  constructor(
    private readonly ttlMs: number,
    private readonly max: number,
    private readonly now: () => number = Date.now,
  ) {}
  get(key: string): V | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (this.now() - e.at > this.ttlMs) { this.map.delete(key); return undefined; }
    return e.value;
  }
  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, { value, at: this.now() });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
}

const num = (name: string, fallback: number): number => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

let shared: Budget | null = null;
/** Process-wide embed budget: 2,000/hour and 20,000/day unless overridden by env. */
function sharedBudget(): Budget {
  return (shared ??= createBudget({
    hourly: num('SEARCH_EMBED_HOURLY', 2000),
    daily: num('SEARCH_EMBED_DAILY', 20000),
  }));
}

/**
 * Run semantic work only when the kill switch is on and the budget allows, bounded
 * by a timeout. Throws SemanticDisabledError / SemanticBudgetError / a timeout error;
 * callers treat every throw as "fall back to keyword". Logs one structured line per run.
 */
export async function guardSemantic<T>(
  label: string,
  work: () => Promise<T>,
  opts: { timeoutMs: number; units?: number; budget?: Budget },
): Promise<T> {
  if (!semanticEnabled()) throw new SemanticDisabledError();
  if (!(opts.budget ?? sharedBudget()).take(opts.units ?? 1)) {
    // eslint-disable-next-line no-console
    console.warn(JSON.stringify({ component: 'search', event: 'semantic.budget_exhausted', label }));
    throw new SemanticBudgetError();
  }
  const started = Date.now();
  try {
    const out = await withTimeout(work(), opts.timeoutMs, label);
    // eslint-disable-next-line no-console
    console.info(JSON.stringify({ component: 'search', event: 'semantic', label, ms: Date.now() - started, outcome: 'ok' }));
    return out;
  } catch (err) {
    const timedOut = err instanceof Error && /timed out/.test(err.message);
    // eslint-disable-next-line no-console
    console.warn(JSON.stringify({ component: 'search', event: 'semantic', label, ms: Date.now() - started, outcome: timedOut ? 'timeout' : 'error' }));
    throw err;
  }
}
