// Ratchet baselines (spec section 4): a committed number that may only go down without --update-baseline.
import fs from "node:fs";
import path from "node:path";

export const BASELINE_DIR = path.resolve(import.meta.dirname, "..", "baselines");

export type Baseline = Record<string, number>;

export function loadBaseline(check: string): Baseline {
  try { return JSON.parse(fs.readFileSync(path.join(BASELINE_DIR, `${check}.json`), "utf8")); }
  catch { return {}; }
}

export interface Verdict { ok: boolean; allowed: number; current: number }

/** current <= baseline (default 0 when the key is absent: new routes start strict). */
export function compare(current: number, baseline: Baseline, key: string): Verdict {
  const allowed = baseline[key] ?? 0;
  return { ok: current <= allowed, allowed, current };
}

/** Rewrite a baseline file from `values` (key -> number). Sorted keys, stable diffs. */
export function writeBaseline(check: string, values: Baseline): void {
  const sorted = Object.fromEntries(Object.entries(values).sort(([a], [b]) => a.localeCompare(b)));
  fs.mkdirSync(BASELINE_DIR, { recursive: true });
  fs.writeFileSync(path.join(BASELINE_DIR, `${check}.json`), JSON.stringify(sorted, null, 2) + "\n");
}
