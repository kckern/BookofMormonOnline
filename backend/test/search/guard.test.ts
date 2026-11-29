import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createBudget,
  guardSemantic,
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
