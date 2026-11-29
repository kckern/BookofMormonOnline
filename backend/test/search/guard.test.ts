import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createBreaker,
  createLimiter,
  createBudget,
  guardSemantic,
  SemanticBreakerOpenError,
  SemanticBusyError,
  SemanticBudgetError,
  SemanticDisabledError,
  semanticEnabled,
  TtlCache,
  withTimeout,
} from '../../src/search/guard.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('semanticEnabled (kill switch)', () => {
  it('is off by default and for unrecognised values', () => {
    expect(semanticEnabled()).toBe(false);
    vi.stubEnv('SEARCH_SEMANTIC_ENABLED', 'maybe');
    expect(semanticEnabled()).toBe(false);
  });
  it('is on only for 1 or true', () => {
    vi.stubEnv('SEARCH_SEMANTIC_ENABLED', '1');
    expect(semanticEnabled()).toBe(true);
    vi.stubEnv('SEARCH_SEMANTIC_ENABLED', 'true');
    expect(semanticEnabled()).toBe(true);
    vi.stubEnv('SEARCH_SEMANTIC_ENABLED', '0');
    expect(semanticEnabled()).toBe(false);
  });
});

describe('withTimeout', () => {
  it('passes a fast result through', async () => {
    await expect(withTimeout(Promise.resolve(7), 50, 'x')).resolves.toBe(7);
  });
  it('rejects when the work hangs, naming the label', async () => {
    await expect(withTimeout(new Promise(() => {}), 20, 'embed')).rejects.toThrow(/embed.*timed out/i);
  });
  it('propagates the work error unchanged', async () => {
    await expect(withTimeout(Promise.reject(new Error('boom')), 50, 'x')).rejects.toThrow('boom');
  });
});

describe('createBudget (in-process embed breaker)', () => {
  it('allows up to the hourly cap, then refuses until the hour rolls over', () => {
    let t = 0;
    const b = createBudget({ hourly: 3, daily: 100, now: () => t });
    expect([b.take(), b.take(), b.take(), b.take()]).toEqual([true, true, true, false]);
    t += 60 * 60 * 1000 + 1;
    expect(b.take()).toBe(true);
  });
  it('enforces the daily cap across hours', () => {
    let t = 0;
    const b = createBudget({ hourly: 100, daily: 4, now: () => t });
    expect(b.take(3)).toBe(true);
    t += 2 * 60 * 60 * 1000;
    expect(b.take(2)).toBe(false); // would be 5 of 4 today
    expect(b.take(1)).toBe(true);
  });
  it('does not charge for a refused request', () => {
    const b = createBudget({ hourly: 2, daily: 100, now: () => 0 });
    expect(b.take(3)).toBe(false);
    expect(b.take(2)).toBe(true);
  });
});

describe('TtlCache', () => {
  it('returns a value until it expires', () => {
    let t = 0;
    const c = new TtlCache<number>(1000, 10, () => t);
    c.set('a', 1);
    expect(c.get('a')).toBe(1);
    t = 1001;
    expect(c.get('a')).toBeUndefined();
  });
  it('evicts the oldest entry past its size cap', () => {
    const c = new TtlCache<number>(1000, 2, () => 0);
    c.set('a', 1); c.set('b', 2); c.set('c', 3);
    expect(c.get('a')).toBeUndefined();
    expect(c.get('c')).toBe(3);
  });
});

describe('guardSemantic', () => {
  it('refuses with SemanticDisabledError when the kill switch is off, without running the work', async () => {
    const fn = vi.fn().mockResolvedValue(1);
    await expect(guardSemantic('t', fn, { timeoutMs: 50 })).rejects.toBeInstanceOf(SemanticDisabledError);
    expect(fn).not.toHaveBeenCalled();
  });
  it('runs the work when enabled', async () => {
    vi.stubEnv('SEARCH_SEMANTIC_ENABLED', '1');
    await expect(guardSemantic('t', async () => 5, { timeoutMs: 50, budget: createBudget({ hourly: 5, daily: 5 }) })).resolves.toBe(5);
  });
  it('refuses with SemanticBudgetError once the budget is spent', async () => {
    vi.stubEnv('SEARCH_SEMANTIC_ENABLED', '1');
    const budget = createBudget({ hourly: 1, daily: 1 });
    await guardSemantic('t', async () => 1, { timeoutMs: 50, budget });
    await expect(guardSemantic('t', async () => 1, { timeoutMs: 50, budget })).rejects.toBeInstanceOf(SemanticBudgetError);
  });
  it('times out hung work so the caller can fall back to keyword', async () => {
    vi.stubEnv('SEARCH_SEMANTIC_ENABLED', '1');
    await expect(
      guardSemantic('t', () => new Promise(() => {}), { timeoutMs: 20, budget: createBudget({ hourly: 5, daily: 5 }) }),
    ).rejects.toThrow(/timed out/i);
  });
});

describe('createLimiter (concurrency)', () => {
  it('runs up to maxConcurrent at once and queues the rest, in order', async () => {
    const limiter = createLimiter({ maxConcurrent: 2, maxQueue: 5 });
    let active = 0; let peak = 0; const order: number[] = [];
    const task = (n: number) => limiter.run(async () => {
      active++; peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      active--; order.push(n);
    });
    await Promise.all([1, 2, 3, 4].map(task));
    expect(peak).toBe(2);
    expect(order).toHaveLength(4);
  });

  it('refuses when the queue is full instead of piling up work', async () => {
    const limiter = createLimiter({ maxConcurrent: 1, maxQueue: 1 });
    const gate = new Promise<void>((r) => setTimeout(r, 30));
    const a = limiter.run(() => gate);
    const b = limiter.run(() => gate); // queued
    await expect(limiter.run(async () => 1)).rejects.toBeInstanceOf(SemanticBusyError);
    await Promise.all([a, b]);
  });

  it('releases the slot when the work throws', async () => {
    const limiter = createLimiter({ maxConcurrent: 1, maxQueue: 1 });
    await expect(limiter.run(async () => { throw new Error('x'); })).rejects.toThrow('x');
    await expect(limiter.run(async () => 7)).resolves.toBe(7);
  });
});

describe('createBreaker (consecutive failures)', () => {
  it('opens after the threshold, stays open for the cooldown, then lets one probe through', () => {
    let t = 0;
    const b = createBreaker({ threshold: 3, cooldownMs: 1000, now: () => t });
    expect(b.allow()).toBe(true);
    b.failure(); b.failure();
    expect(b.allow()).toBe(true);
    b.failure(); // third consecutive failure: open
    expect(b.allow()).toBe(false);
    t = 999;
    expect(b.allow()).toBe(false);
    t = 1000;
    expect(b.allow()).toBe(true); // half-open probe
    b.success();
    expect(b.allow()).toBe(true);
  });

  it('a success resets the failure count', () => {
    const b = createBreaker({ threshold: 2, cooldownMs: 1000, now: () => 0 });
    b.failure(); b.success(); b.failure();
    expect(b.allow()).toBe(true);
  });
});

describe('guardSemantic with the breaker and limiter', () => {
  it('an open breaker refuses without running the work', async () => {
    vi.stubEnv('SEARCH_SEMANTIC_ENABLED', '1');
    const breaker = createBreaker({ threshold: 1, cooldownMs: 60000 });
    const budget = createBudget({ hourly: 50, daily: 50 });
    const fail = () => guardSemantic('t', async () => { throw new Error('qdrant down'); }, { timeoutMs: 50, budget, breaker });
    await expect(fail()).rejects.toThrow('qdrant down');
    const work = vi.fn().mockResolvedValue(1);
    await expect(guardSemantic('t', work, { timeoutMs: 50, budget, breaker })).rejects.toBeInstanceOf(SemanticBreakerOpenError);
    expect(work).not.toHaveBeenCalled();
  });

  it('a timeout counts as a failure toward the breaker', async () => {
    vi.stubEnv('SEARCH_SEMANTIC_ENABLED', '1');
    const breaker = createBreaker({ threshold: 1, cooldownMs: 60000 });
    const budget = createBudget({ hourly: 50, daily: 50 });
    await expect(guardSemantic('t', () => new Promise(() => {}), { timeoutMs: 10, budget, breaker })).rejects.toThrow(/timed out/);
    await expect(guardSemantic('t', async () => 1, { timeoutMs: 50, budget, breaker })).rejects.toBeInstanceOf(SemanticBreakerOpenError);
  });
});
