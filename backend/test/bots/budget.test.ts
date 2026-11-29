import { afterEach, describe, expect, test } from 'vitest';
import { consumeBotGenerationBudget, evaluateBudget, budgetKeys } from '../../src/bots/budget.js';

const saved = { ...process.env };
afterEach(() => {
  for (const key of ['BOT_LLM_MOCK', 'BOT_LLM_HOURLY_LIMIT', 'BOT_LLM_DAILY_LIMIT']) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe('evaluateBudget (pure rule)', () => {
  const limits = { hourly: 30, daily: 100 };
  test('allows while both counters are within their limits', () => {
    expect(evaluateBudget({ hourly: 30, daily: 100 }, limits)).toEqual({ allowed: true, hourlyCount: 30, dailyCount: 100 });
  });
  test('refuses past the hourly limit', () => {
    expect(evaluateBudget({ hourly: 31, daily: 31 }, limits)).toEqual({
      allowed: false, reason: 'hourly-limit', hourlyCount: 31, dailyCount: 31,
    });
  });
  test('refuses past the daily limit even when the hour is fine', () => {
    expect(evaluateBudget({ hourly: 5, daily: 101 }, limits)).toEqual({
      allowed: false, reason: 'daily-limit', hourlyCount: 5, dailyCount: 101,
    });
  });
  test('the hourly limit wins when both are exceeded', () => {
    expect(evaluateBudget({ hourly: 31, daily: 101 }, limits).reason).toBe('hourly-limit');
  });
});

describe('budgetKeys', () => {
  test('buckets by UTC hour and day', () => {
    expect(budgetKeys(new Date('2026-11-29T05:42:10Z'))).toEqual({ hour: 'hour:2026-11-29T05', day: 'day:2026-11-29' });
  });
});

describe('bot generation budget', () => {
  test('does not charge deterministic mock generation', async () => {
    process.env.BOT_LLM_MOCK = '1';
    let called = false;
    await expect(consumeBotGenerationBudget(async () => { called = true; return { hourly: 1, daily: 1 }; }))
      .resolves.toEqual({ allowed: true });
    expect(called).toBe(false);
  });

  test('charges once per call and allows within the default limits', async () => {
    delete process.env.BOT_LLM_MOCK;
    const seen: string[][] = [];
    const r = await consumeBotGenerationBudget(async (h, d) => { seen.push([h, d]); return { hourly: 1, daily: 1 }; });
    expect(r.allowed).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]![0]).toMatch(/^hour:\d{4}-\d\d-\d\dT\d\d$/);
    expect(seen[0]![1]).toMatch(/^day:\d{4}-\d\d-\d\d$/);
  });

  test('honours env limits', async () => {
    delete process.env.BOT_LLM_MOCK;
    process.env.BOT_LLM_HOURLY_LIMIT = '2';
    await expect(consumeBotGenerationBudget(async () => ({ hourly: 3, daily: 3 }))).resolves.toMatchObject({
      allowed: false, reason: 'hourly-limit',
    });
  });

  test('fails closed when the counter errors', async () => {
    delete process.env.BOT_LLM_MOCK;
    await expect(consumeBotGenerationBudget(async () => { throw new Error('offline'); })).resolves.toEqual({
      allowed: false, reason: 'limiter-error',
    });
  });
});

// Real-DB path: needs the bom_bot_budget table and write access; skips otherwise.
describe('databaseBudgetCounter (integration)', () => {
  test('increments atomically per bucket and reports both counts', async () => {
    const { sql } = await import('kysely');
    let db: import('kysely').Kysely<never>;
    try {
      const { getDb } = await import('../../src/data/db.js');
      db = getDb() as never;
      await sql`INSERT INTO bom_bot_budget (bucket, used) VALUES ('test_probe', 0) ON DUPLICATE KEY UPDATE used = used`.execute(db);
      await sql`DELETE FROM bom_bot_budget WHERE bucket = 'test_probe'`.execute(db);
    } catch {
      console.warn('  ↳ SKIPPED (no table or write access)');
      return;
    }
    const { databaseBudgetCounter } = await import('../../src/bots/budget.js');
    const hour = `hour:test-${Date.now()}`;
    const day = `day:test-${Date.now()}`;
    try {
      expect(await databaseBudgetCounter(hour, day)).toEqual({ hourly: 1, daily: 1 });
      expect(await databaseBudgetCounter(hour, day)).toEqual({ hourly: 2, daily: 2 });
      delete process.env.BOT_LLM_MOCK;
      process.env.BOT_LLM_HOURLY_LIMIT = '2';
      // the third charge in the same bucket is over the limit of 2
      await expect(consumeBotGenerationBudget((h, d) => databaseBudgetCounter(hour, day))).resolves.toMatchObject({
        allowed: false, reason: 'hourly-limit', hourlyCount: 3,
      });
    } finally {
      await sql`DELETE FROM bom_bot_budget WHERE bucket IN (${hour}, ${day})`.execute(db);
    }
  });
});
