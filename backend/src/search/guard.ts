// Guards for the semantic (embedding + Qdrant) search tier: a kill switch, a hard
// timeout so a hung backend can never hang a search, an in-process work budget,
// a concurrency limiter, a circuit breaker, and a small TTL cache. All in-process: prod runs one backend process and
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

export class SemanticBusyError extends Error {
  constructor() { super('semantic search is busy'); this.name = 'SemanticBusyError'; }
}

export class SemanticBreakerOpenError extends Error {
  constructor() { super('semantic search circuit is open'); this.name = 'SemanticBreakerOpenError'; }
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

export interface Limiter { run<T>(work: () => Promise<T>): Promise<T> }

/**
 * Bound in-flight semantic work. With a local model every embed is CPU on a 2-vCPU box shared
 * with Next and the API, so at most `maxConcurrent` run at once, up to `maxQueue` wait, and the
 * rest are refused (the caller falls back to keyword) instead of piling up.
 */
export function createLimiter(opts: { maxConcurrent: number; maxQueue: number }): Limiter {
  let active = 0;
  const waiting: (() => void)[] = [];
  const release = (): void => {
    const next = waiting.shift();
    if (next) next(); else active--;
  };
  return {
    async run<T>(work: () => Promise<T>): Promise<T> {
      if (active >= opts.maxConcurrent) {
        if (waiting.length >= opts.maxQueue) throw new SemanticBusyError();
        await new Promise<void>((resolve) => waiting.push(resolve)); // slot handed over by release()
      } else {
        active++;
      }
      try { return await work(); } finally { release(); }
    },
  };
}

export interface Breaker { allow(): boolean; success(): void; failure(): void }

/** Open after `threshold` consecutive failures; after `cooldownMs` let a probe through. */
export function createBreaker(opts: { threshold: number; cooldownMs: number; now?: () => number }): Breaker {
  const now = opts.now ?? Date.now;
  let failures = 0;
  let openedAt: number | null = null;
  return {
    allow() {
      if (openedAt === null) return true;
      if (now() - openedAt >= opts.cooldownMs) { openedAt = now(); return true; } // half-open: one probe per cooldown
      return false;
    },
    success() { failures = 0; openedAt = null; },
    failure() { failures++; if (failures >= opts.threshold) openedAt = now(); },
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

let sharedLim: Limiter | null = null;
const sharedLimiter = (): Limiter => (sharedLim ??= createLimiter({
  maxConcurrent: num('SEARCH_MAX_CONCURRENT', 2),
  maxQueue: num('SEARCH_MAX_QUEUE', 20),
}));

let sharedBrk: Breaker | null = null;
const sharedBreaker = (): Breaker => (sharedBrk ??= createBreaker({
  threshold: num('SEARCH_BREAKER_THRESHOLD', 5),
  cooldownMs: num('SEARCH_BREAKER_COOLDOWN_MS', 30_000),
}));

/** highlight() embeds every clause window of the text (tens of local embeds): off unless asked for. */
export function highlightEnabled(): boolean {
  const v = process.env['SEARCH_HIGHLIGHT_ENABLED'];
  return v === '1' || v === 'true';
}

/**
 * Run semantic work only when the kill switch is on and the budget allows, bounded
 * by a timeout. Throws SemanticDisabledError / SemanticBudgetError / a timeout error;
 * callers treat every throw as "fall back to keyword". Logs one structured line per run.
 */
export async function guardSemantic<T>(
  label: string,
  work: () => Promise<T>,
  opts: { timeoutMs: number; units?: number; budget?: Budget; breaker?: Breaker; limiter?: Limiter },
): Promise<T> {
  if (!semanticEnabled()) throw new SemanticDisabledError();
  const breaker = opts.breaker ?? sharedBreaker();
  if (!breaker.allow()) throw new SemanticBreakerOpenError();
  if (!(opts.budget ?? sharedBudget()).take(opts.units ?? 1)) {
    // eslint-disable-next-line no-console
    console.warn(JSON.stringify({ component: 'search', event: 'semantic.budget_exhausted', label }));
    throw new SemanticBudgetError();
  }
  const started = Date.now();
  try {
    const out = await (opts.limiter ?? sharedLimiter()).run(() => withTimeout(work(), opts.timeoutMs, label));
    breaker.success();
    // eslint-disable-next-line no-console
    console.info(JSON.stringify({ component: 'search', event: 'semantic', label, ms: Date.now() - started, outcome: 'ok' }));
    return out;
  } catch (err) {
    // Being refused for load is not a backend failure; everything else (errors, timeouts) is.
    if (!(err instanceof SemanticBusyError)) breaker.failure();
    const timedOut = err instanceof Error && /timed out/.test(err.message);
    // eslint-disable-next-line no-console
    console.warn(JSON.stringify({
      component: 'search', event: 'semantic', label, ms: Date.now() - started,
      outcome: err instanceof SemanticBusyError ? 'busy' : timedOut ? 'timeout' : 'error',
    }));
    throw err;
  }
}
