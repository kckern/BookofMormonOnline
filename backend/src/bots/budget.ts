import { sql } from 'kysely';

export interface BotBudgetResult {
  allowed: boolean;
  reason?: 'hourly-limit' | 'daily-limit' | 'limiter-error';
  hourlyCount?: number;
  dailyCount?: number;
}

/** Increments the hour and day buckets by one and returns their new counts. */
export type BudgetCounter = (hourKey: string, dayKey: string) => Promise<{ hourly: number; daily: number }>;

function positiveInt(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] || '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** UTC hour and day bucket keys. */
export function budgetKeys(now: Date): { hour: string; day: string } {
  const iso = now.toISOString();
  return { hour: `hour:${iso.slice(0, 13)}`, day: `day:${iso.slice(0, 10)}` };
}

/** The spend rule: refuse once a counter is past its limit (hourly wins a tie). */
export function evaluateBudget(
  counts: { hourly: number; daily: number },
  limits: { hourly: number; daily: number },
): BotBudgetResult {
  const base = { hourlyCount: counts.hourly, dailyCount: counts.daily };
  if (counts.hourly > limits.hourly) return { allowed: false, reason: 'hourly-limit', ...base };
  if (counts.daily > limits.daily) return { allowed: false, reason: 'daily-limit', ...base };
  return { allowed: true, ...base };
}

/**
 * Default counter: two atomic upserts on bom_bot_budget, then one read. Durable across
 * restarts and across the overlapping blue/green containers, and needs no extra service
 * (the previous guard needed Redis, which prod does not run). Counts are charged before
 * the check, so concurrent callers can only over-count, never slip past the limit.
 */
export const databaseBudgetCounter: BudgetCounter = async (hourKey, dayKey) => {
  // Lazy: importing the DB module validates env, which pure callers and tests do not need.
  const { getDb } = await import('../data/db.js');
  const db = getDb();
  for (const key of [hourKey, dayKey]) {
    await sql`INSERT INTO bom_bot_budget (bucket, used) VALUES (${key}, 1)
      ON DUPLICATE KEY UPDATE used = used + 1`.execute(db);
  }
  const { rows } = await sql<{ bucket: string; used: number }>`
    SELECT bucket, used FROM bom_bot_budget WHERE bucket IN (${hourKey}, ${dayKey})`.execute(db);
  const used = new Map(rows.map((r) => [r.bucket, Number(r.used)]));
  const hourly = used.get(hourKey);
  const daily = used.get(dayKey);
  // A missing row means the write did not land (read-only/sandbox DB): refuse, never guess.
  if (hourly === undefined || daily === undefined) throw new Error('budget counters unavailable');
  return { hourly, daily };
};

/** Global spend guard for real LLM generation. Fails closed if the counter cannot be read. */
export async function consumeBotGenerationBudget(counter: BudgetCounter = databaseBudgetCounter): Promise<BotBudgetResult> {
  if (process.env['BOT_LLM_MOCK']) return { allowed: true };
  const limits = { hourly: positiveInt('BOT_LLM_HOURLY_LIMIT', 30), daily: positiveInt('BOT_LLM_DAILY_LIMIT', 100) };
  const keys = budgetKeys(new Date());
  try {
    return evaluateBudget(await counter(keys.hour, keys.day), limits);
  } catch {
    return { allowed: false, reason: 'limiter-error' };
  }
}
