// Report (spec 3.5). Specs append rows to report/rows/<pid>.jsonl via emit(); bin/ux.mjs folds them
// into report/ux-report.json + report.md and derives the exit code. Erasable TS only.
import fs from "node:fs";
import path from "node:path";

export const REPORT_DIR = process.env.UX_REPORT_DIR ? path.resolve(process.env.UX_REPORT_DIR) : path.resolve(import.meta.dirname, "..", "report");
export type Status = "pass" | "fail" | "warn" | "skip" | "infra";

export interface Row {
  check: string;
  routeId: string;
  project: string;
  status: Status;
  metrics?: Record<string, number | string | boolean>;
  details?: { rule?: string; nodes?: number; sample?: string; note?: string }[];
  baseline?: Record<string, number>;
  artifacts?: string[];
  quarantined?: boolean;
  at?: number;
}

export function emit(row: Row): void {
  const dir = path.join(REPORT_DIR, "rows");
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, `${process.pid}.jsonl`), JSON.stringify({ ...row, at: Date.now() }) + "\n");
}

export function readRows(dir = REPORT_DIR): Row[] {
  const rows: Row[] = [];
  const rd = path.join(dir, "rows");
  if (!fs.existsSync(rd)) return rows;
  for (const f of fs.readdirSync(rd)) {
    if (!f.endsWith(".jsonl")) continue;
    for (const line of fs.readFileSync(path.join(rd, f), "utf8").split("\n")) if (line.trim()) rows.push(JSON.parse(line));
  }
  // last attempt wins per (check, route, project): a retry replaces, never hides, the earlier row
  rows.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  const last = new Map<string, Row>();
  for (const r of rows) last.set(`${r.check}|${r.routeId}|${r.project}`, r);
  return [...last.values()];
}

export interface Quarantine { check: string; routeId: string; project?: string; reason: string; expires: string }

export function applyQuarantine(rows: Row[], q: Quarantine[], now = Date.now()): Row[] {
  return rows.map((r) => {
    const hit = q.find((x) => x.check === r.check && x.routeId === r.routeId && (!x.project || x.project === r.project) && Date.parse(x.expires) >= now);
    return hit && r.status === "fail" ? { ...r, status: "warn" as Status, quarantined: true } : r;
  });
}

export function summarise(rows: Row[]) {
  const s = { pass: 0, fail: 0, warn: 0, skip: 0, infra: 0, quarantined: 0 };
  for (const r of rows) { s[r.status]++; if (r.quarantined) s.quarantined++; }
  return s;
}

/** 0 pass, 1 gate failed, 2 infra. (3 = lint, decided by bin/lint.mjs.) Infra wins: a half-mocked page proves nothing. */
export function exitCodeFor(s: ReturnType<typeof summarise>, total: number): number {
  if (s.infra > 0 || total === 0) return 2;
  return s.fail > 0 ? 1 : 0;
}

export function toMarkdown(report: { run: Record<string, unknown>; results: Row[]; summary: Record<string, number> }): string {
  const { run, results, summary } = report;
  const L: string[] = [];
  L.push("# UX report", "");
  L.push(`mode \`${run.mode}\` · base \`${run.base}\` · sha \`${run.sha}\` · ${run.startedAt}`, "");
  L.push(`**pass ${summary.pass} · fail ${summary.fail} · warn ${summary.warn} · skip ${summary.skip} · infra ${summary.infra}** (quarantined ${summary.quarantined})`, "");
  const bad = results.filter((r) => r.status === "fail" || r.status === "infra");
  if (bad.length) {
    L.push("## Failures", "", "| status | check | route | project | detail |", "|---|---|---|---|---|");
    for (const r of bad) L.push(`| ${r.status} | ${r.check} | ${r.routeId} | ${r.project} | ${(r.details || []).map((d) => d.note || d.rule || "").join("; ").replace(/\|/g, "/").slice(0, 160)} |`);
    L.push("");
  }
  L.push("## All results", "", "| status | check | route | project | metrics |", "|---|---|---|---|---|");
  for (const r of results) L.push(`| ${r.status} | ${r.check} | ${r.routeId} | ${r.project} | ${Object.entries(r.metrics || {}).map(([k, v]) => `${k}=${v}`).join(" ")} |`);
  return L.join("\n") + "\n";
}
