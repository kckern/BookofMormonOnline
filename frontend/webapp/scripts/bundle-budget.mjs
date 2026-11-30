#!/usr/bin/env node
// Bundle-size budget. Run after `npm run build` (reads build/):
//   node scripts/bundle-budget.mjs            check against bundle-budget.json, exit 1 if over
//   node scripts/bundle-budget.mjs --update   rewrite bundle-budget.json from this build (+2% headroom)
//   BUNDLE_BUILD_DIR=/some/outDir node scripts/bundle-budget.mjs   measure a build outside build/
// Measures gzip bytes (what users download). "Initial" = the entry script plus every chunk index.html
// loads up front (module scripts and modulepreload links); lazy route chunks are only in the total.
import { readFileSync, readdirSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// BUNDLE_BUILD_DIR measures a build emitted elsewhere (`vite build --outDir X`), leaving build/ alone.
const BUILD = process.env.BUNDLE_BUILD_DIR ? resolve(process.env.BUNDLE_BUILD_DIR) : join(ROOT, "build");
const BUDGET_FILE = join(ROOT, "bundle-budget.json");
const kb = (n) => Math.round((n / 1024) * 10) / 10;

if (!existsSync(join(BUILD, "index.html"))) {
  console.error("bundle-budget: build/ not found — run `npm run build` first");
  process.exit(2);
}

const walk = (dir, ext) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name), ext) : e.name.endsWith(ext) ? [join(dir, e.name)] : [],
      )
    : [];
const gz = (f) => gzipSync(readFileSync(f), { level: 9 }).length;

const js = walk(join(BUILD, "static"), ".js").map((f) => ({ file: f.slice(BUILD.length + 1), gz: gz(f) }));
const css = walk(join(BUILD, "static"), ".css").map((f) => ({ file: f.slice(BUILD.length + 1), gz: gz(f) }));

const html = readFileSync(join(BUILD, "index.html"), "utf8");
const initialRefs = new Set(
  [...html.matchAll(/(?:src|href)="\/?(static\/js\/[^"]+\.js)"/g)].map((m) => m[1]),
);
const initial = js.filter((c) => initialRefs.has(c.file));
const entry = js.find((c) => /static\/js\/main\.[^/]+\.js$/.test(c.file));

const measured = {
  entryJsGzipKB: kb(entry?.gz ?? 0),
  initialJsGzipKB: kb(initial.reduce((a, c) => a + c.gz, 0)),
  totalJsGzipKB: kb(js.reduce((a, c) => a + c.gz, 0)),
  totalCssGzipKB: kb(css.reduce((a, c) => a + c.gz, 0)),
};

if (process.argv.includes("--update")) {
  const budget = Object.fromEntries(Object.entries(measured).map(([k, v]) => [k, Math.ceil(v * 1.02)]));
  budget.tolerancePct = 3;
  writeFileSync(BUDGET_FILE, JSON.stringify(budget, null, 2) + "\n");
  console.log("bundle-budget.json updated:", budget);
  process.exit(0);
}

const budget = JSON.parse(readFileSync(BUDGET_FILE, "utf8"));
const tol = 1 + (budget.tolerancePct ?? 3) / 100;
const rows = Object.entries(measured).map(([k, v]) => ({ k, v, max: budget[k], over: v > budget[k] * tol }));
const top = [...js].sort((a, b) => b.gz - a.gz).slice(0, 10);

const lines = [
  "### Bundle size (gzip)",
  "",
  "| Metric | Now | Budget | Status |",
  "|---|---|---|---|",
  ...rows.map((r) => `| ${r.k} | ${r.v} KB | ${r.max} KB (+${budget.tolerancePct ?? 3}%) | ${r.over ? "OVER" : "ok"} |`),
  "",
  "Largest chunks: " + top.map((c) => `${c.file.replace("static/js/", "")} ${kb(c.gz)} KB`).join(", "),
  `Initial load: ${initial.map((c) => c.file.replace("static/js/", "")).join(", ") || "(none found)"}`,
];
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");

const failed = rows.filter((r) => r.over);
if (failed.length) {
  console.error(
    `\nbundle-budget: over budget: ${failed.map((r) => `${r.k} ${r.v} KB > ${r.max} KB`).join("; ")}.\n` +
      "If the growth is intended, run `node scripts/bundle-budget.mjs --update` and commit bundle-budget.json.",
  );
  process.exit(1);
}
