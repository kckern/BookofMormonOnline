#!/usr/bin/env node
// Fixture recorder (spec 2.4). Run on the dev host against the live backend; NEVER sends a token.
//   node bin/record.mjs --routes all|id,id [--base http://localhost:8201] [--truncate 40] [--dry-run]
// Denylisted root fields (user/messaging) are served live but never written: those routes use fixtures/synthetic/.
// Exit: 0 ok · 2 route did not reach ready / base unreachable · 3 privacy scrub hit (nothing written).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { ROUTES } from "../routes.ts";
import { PROJECTS } from "../matrix.ts";
import { recordFixtures, FIXTURES_DIR } from "../lib/network.ts";
import { installObservers, seedTheme, seedRandom } from "../lib/observers.ts";
import { RANDOM_SEED, CLOCK_TIME } from "../lib/harness.ts";
import { scrub } from "../lib/scrub.mjs";

const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true); };
const base = flag("base", "http://localhost:8201");
const dry = argv.includes("--dry-run");
const truncate = Number(flag("truncate", 0)) || 0;
// --accept-redaction route:kind[,route:kind]: let a scrub hit of that kind on that route through (value is redacted
// in the written file regardless). For editorial public content, e.g. a contact e-mail printed on /about.
const accepted = new Set(String(flag("accept-redaction", "")).split(",").filter(Boolean));
const scroll = Number(flag("scroll", 0)) || 0;
const perSig = Number(flag("per-sig", 0)) || 0; // keep at most N entries per root-field set (infinite feeds / random samplers)
const want = String(flag("routes", "")).split(",").filter(Boolean);
if (!want.length) { console.error("usage: record.mjs --routes all|id,id [--truncate 40] [--dry-run] [--base URL]"); process.exit(2); }
const routes = want.includes("all") ? ROUTES : ROUTES.filter((r) => want.includes(r.id));
if (!routes.length) { console.error("record: no matching routes"); process.exit(2); }

const outDir = dry ? fs.mkdtempSync(path.join(os.tmpdir(), "ux-record-")) : path.join(FIXTURES_DIR, "sets");
fs.mkdirSync(outDir, { recursive: true });
let sha = "unknown";
try { sha = execSync("git rev-parse --short HEAD", { cwd: path.resolve(import.meta.dirname, "..") }).toString().trim(); } catch { /* ignore */ }

const TRUNCATE_MIN_BYTES = 60_000; // --truncate N only applies to responses larger than this
// Root fields that are never truncated: a cut dictionary shows raw label keys on every screen.
const NEVER_TRUNCATE = new Set(["labels", "tokensignin"]);
function trim(body, limit) {
  const cut = [];
  const walk = (v, depth, p) => {
    if (Array.isArray(v)) {
      if (depth <= 2 && v.length > limit) { cut.push(`${p}:${v.length}->${limit}`); v = v.slice(0, limit); }
      return v.map((x, i) => walk(x, depth + 1, `${p}[]`));
    }
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, depth === 0 && NEVER_TRUNCATE.has(k.toLowerCase()) ? x : walk(x, depth + 1, `${p}.${k}`)]));
    return v;
  };
  return { body: limit ? walk(body, -1, "$") : body, cut };
}

const project = PROJECTS.find((p) => p.id === "desktop-light");
const browser = await chromium.launch();
const perRoute = new Map();
const hits = [];
const denied = new Map();
for (const route of routes) {
  const ctx = await browser.newContext({ viewport: project.viewport, userAgent: project.userAgent, colorScheme: "light", serviceWorkers: "block", locale: "en-US", timezoneId: "America/Denver" });
  await ctx.addInitScript(installObservers);
  await ctx.addInitScript(seedTheme, false);
  await ctx.addInitScript(seedRandom, RANDOM_SEED);
  const truncated = [];
  const rec = await recordFixtures(ctx, {
    base,
    transform: (body, fields) => {
      // Only big list responses are cut: shrinking a small editorial list changes what the page shows (year filters etc.).
      const t = trim(body, JSON.stringify(body).length > TRUNCATE_MIN_BYTES ? truncate : 0);
      truncated.push(...t.cut.map((c) => `${fields.join("+")}:${c}`));
      const s = scrub(t.body, { keys: true });
      for (const h of s.hits) if (!accepted.has(`${route.id}:${h.kind}`)) hits.push(`${route.id}: ${fields.join(",")} ${h.path} (${h.kind})`);
      return s.value;
    },
  });
  const page = await ctx.newPage();
  if (route.flags?.clock) await page.clock.install({ time: new Date(CLOCK_TIME) });
  try {
    await page.goto(base + route.path, { waitUntil: "commit" });
    await page.locator(route.ready).first().waitFor({ state: "visible", timeout: 60_000 });
    await page.waitForTimeout(2500);
    // Optional scroll sweep (--scroll N): replay never scrolls, so the default records exactly the queries a no-scroll load issues.
    for (let y = 0; y < scroll; y++) { await page.mouse.wheel(0, 900).catch(() => {}); await page.waitForTimeout(500); }
    await page.waitForTimeout(2000);
  } catch (e) {
    console.error(`record: ${route.id} did not reach ready (${route.ready}): ${String(e).split("\n")[0]}`);
    await browser.close(); process.exit(2);
  } finally { await ctx.close().catch(() => {}); }
  // query text is scrubbed too (own hosts / tokens must not survive in `query`)
  const entries = rec.entries.map((e) => scrub(e, { keys: false }).value);
  if (perSig) { const n = new Map(); for (let i = 0; i < entries.length; i++) { const sg = [...new Set(entries[i].rootFields)].sort().join(","); n.set(sg, (n.get(sg) || 0) + 1); if (n.get(sg) > perSig) entries[i] = null; } }
  denied.set(route.id, [...new Set(rec.denied)]);
  perRoute.set(route.id, { entries: entries.filter(Boolean), truncated });
  console.log(`record: ${route.id}: ${entries.length} queries${rec.denied.length ? `, denylisted served live (not written): ${[...new Set(rec.denied)].join(",")}` : ""}`);
}
await browser.close();

if (hits.length) {
  console.error("record: privacy scrub hit; nothing written. A hit usually means the field belongs on the denylist (lib/keys.mjs):");
  for (const h of hits) console.error("  " + h);
  process.exit(3);
}

// Hoist queries every recorded route issued (the startup queries) into core.json. Needs >= 2 routes.
const coreFile = path.join(outDir, "core.json");
let committedCore = new Set();
try { committedCore = new Set(JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "sets", "core.json"), "utf8")).entries.map((e) => e.key)); } catch { /* none yet */ }
let core = { entries: [] };
try { core = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "sets", "core.json"), "utf8")); } catch { /* first run */ }
if (perRoute.size >= 2) {
  const sets = [...perRoute.values()].map((r) => new Set(r.entries.map((e) => e.key)));
  const common = [...sets[0]].filter((k) => sets.every((s) => s.has(k)));
  const byKey = new Map(core.entries.map((e) => [e.key, e]));
  for (const k of common) byKey.set(k, [...perRoute.values()][0].entries.find((e) => e.key === k));
  core.entries = [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
  for (const r of perRoute.values()) r.entries = r.entries.filter((e) => !common.includes(e.key));
}
const metaFor = (id, extra = {}) => ({ recordedAt: new Date().toISOString(), base, lang: "en", routeId: id, appSha: sha, ...extra });
const write = (file, obj) => fs.writeFileSync(file, JSON.stringify(obj, null, 2) + "\n");
write(coreFile, { meta: metaFor("core"), entries: core.entries });
for (const [id, r] of perRoute) { if (perRoute.size === 1) r.entries = r.entries.filter((e) => !committedCore.has(e.key)); }
for (const [id, r] of perRoute) write(path.join(outDir, `${id}.json`), { meta: metaFor(id, r.truncated.length ? { truncated: r.truncated } : {}), entries: r.entries });

if (dry) {
  // fixture-drift: compare against committed sets (new keys, missing keys, byte delta)
  let drift = 0;
  for (const f of fs.readdirSync(outDir)) {
    const cur = path.join(FIXTURES_DIR, "sets", f);
    const keys = (file) => { try { return new Map(JSON.parse(fs.readFileSync(file, "utf8")).entries.map((e) => [e.key, JSON.stringify(e.body).length])); } catch { return new Map(); } };
    const a = keys(cur), b = keys(path.join(outDir, f));
    const added = [...b.keys()].filter((k) => !a.has(k)).length, removed = [...a.keys()].filter((k) => !b.has(k)).length;
    const changed = [...b].filter(([k, n]) => a.has(k) && a.get(k) !== n).length;
    if (added || removed || changed) drift++;
    console.log(`fixture-drift ${f}: +${added} -${removed} ~${changed}`);
  }
  console.log(`record: dry run -> ${outDir} (${drift} set(s) drifted)`);
}
console.log(`record: wrote ${perRoute.size} set(s)${dry ? " (dry-run, temp dir)" : ""}; denylisted fields never written. Review: git diff --stat ux/fixtures`);
