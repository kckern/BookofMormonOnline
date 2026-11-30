#!/usr/bin/env node
// The ONE runner (spec 3.5). Needs Node >= 22.18 (runs erasable .ts natively; CI uses 24).
//   node bin/ux.mjs [--check smoke,layout] [--routes id,glob*] [--tag pr|nightly] [--project p1,p2]
//                   [--mode fixture|live] [--base URL] [--update-baseline] [--grep re] [--workers n]
// Exit: 0 pass · 1 gate failed · 2 infra (fixture miss, unmocked request, preview down, ready timeout) · 3 lint.
import { spawnSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PROJECTS } from "../matrix.ts";
import { readRows, applyQuarantine, summarise, exitCodeFor, toMarkdown, REPORT_DIR } from "../lib/report.ts";
import { loadBaseline, writeBaseline } from "../lib/baseline.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? (argv[i + 1]?.startsWith("--") ? true : argv[i + 1] ?? true) : undefined; };
const has = (n) => argv.includes(`--${n}`);

const mode = flag("mode") || "fixture";
if (!["fixture", "live"].includes(mode)) { console.error(`ux: --mode must be fixture|live`); process.exit(2); }
const baseArg = flag("base");
const base = baseArg || (mode === "live" ? "http://localhost:8201" : "http://localhost:8299");
const tag = flag("tag") || "";
const checks = (flag("check") || "smoke,layout").split(",").filter(Boolean);
const updateBaseline = has("update-baseline");

// Fixture mode: lint first (privacy/size/routes table). Fixtures that fail lint must never be replayed.
if (mode === "fixture") {
  const lint = spawnSync(process.execPath, [path.join(ROOT, "bin/lint.mjs"), "--quiet"], { stdio: "inherit" });
  if (lint.status !== 0) { console.error("ux: lint failed (exit 3)"); process.exit(3); }
}

const files = [];
for (const c of checks) {
  const hit = [`checks/${c}.spec.ts`, `checks/${c}`].find((p) => fs.existsSync(path.join(ROOT, p)));
  if (!hit) { console.error(`ux: unknown or not-yet-implemented check '${c}'`); process.exit(2); }
  files.push(hit.replace(/\.spec\.ts$/, ""));
}
const projects = (flag("project") || PROJECTS.filter((p) => p.tags.includes(tag || "pr")).map((p) => p.id).join(",")).split(",");
for (const p of projects) if (!PROJECTS.some((x) => x.id === p)) { console.error(`ux: unknown project '${p}'`); process.exit(2); }

fs.rmSync(path.join(REPORT_DIR, "rows"), { recursive: true, force: true });
fs.rmSync(path.join(ROOT, "test-results"), { recursive: true, force: true });
fs.mkdirSync(REPORT_DIR, { recursive: true });

const env = {
  ...process.env,
  UX_MODE: mode,
  UX_BASE: base,
  ...(baseArg || mode === "live" ? { UX_BASE_GIVEN: "1" } : {}),
  UX_TAG: tag,
  UX_ROUTES: flag("routes") || "",
  UX_UPDATE_BASELINE: updateBaseline ? "1" : "0",
  UX_WORKERS: String(flag("workers") || process.env.UX_WORKERS || (process.env.CI ? 2 : 1)),
};
const startedAt = new Date().toISOString();
const pwArgs = ["test", ...files, "--config", "playwright.config.ts", ...projects.map((p) => `--project=${p}`), ...(flag("grep") ? [`--grep=${flag("grep")}`] : [])];
const pw = spawnSync(path.join(ROOT, "node_modules/.bin/playwright"), pwArgs, { cwd: ROOT, env, stdio: "inherit" });

let quarantine = [];
try { quarantine = JSON.parse(fs.readFileSync(path.join(ROOT, "quarantine.json"), "utf8")); } catch { /* none */ }
const results = applyQuarantine(readRows(), quarantine);
const summary = summarise(results);
let sha = "unknown";
try { sha = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim(); } catch { /* not a checkout */ }
const report = { run: { sha, startedAt, mode, base, projects, checks }, results, summary };
fs.writeFileSync(path.join(REPORT_DIR, "ux-report.json"), JSON.stringify(report, null, 2) + "\n");
const md = toMarkdown(report);
fs.writeFileSync(path.join(REPORT_DIR, "report.md"), md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);

let code = exitCodeFor(summary, results.length);
// Playwright died with no rows (preview not reachable, config error): infra, never "pass".
if (pw.status !== 0 && results.length === 0) code = 2;

if (updateBaseline && mode === "live") console.error("ux: --update-baseline ignored in live mode (baselines are measured on the production build)");
if (updateBaseline && mode === "fixture" && code !== 2) {
  const cur = loadBaseline("console");
  for (const r of results) if (r.check === "smoke" && r.status !== "infra" && r.metrics) cur[`${r.routeId}.${r.project}`] = Number(r.metrics.consoleErrors) || 0;
  writeBaseline("console", cur);
  console.log("ux: wrote baselines/console.json");
}

for (const r of results.filter((x) => x.status === "fail" || x.status === "infra"))
  console.log(`  ${r.status.toUpperCase()} ${r.check} ${r.routeId} [${r.project}] ${(r.details || []).map((d) => d.note || d.rule).join("; ").slice(0, 200)}`);
console.log(`ux: pass ${summary.pass} fail ${summary.fail} warn ${summary.warn} skip ${summary.skip} infra ${summary.infra} -> exit ${code}  (${path.relative(process.cwd(), REPORT_DIR) || "."}/report.md)`);
process.exit(code);
