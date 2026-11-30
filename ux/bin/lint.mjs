#!/usr/bin/env node
// ux:lint (spec 2.4, 2.5, 3.4, 7): pure node, no browser. Exit 3 on any finding.
import fs from "node:fs";
import path from "node:path";
import { ROUTES } from "../routes.ts";
import { PROJECT_IDS } from "../matrix.ts";
import { findings } from "../lib/scrub.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const FIX = path.join(ROOT, "fixtures");
const quiet = process.argv.includes("--quiet");
const MAX_SET = 400 * 1024, MAX_TOTAL = 12 * 1024 * 1024;
const errs = [];
const err = (m) => errs.push(m);

// --- routes table
const ids = new Set();
for (const r of ROUTES) {
  if (ids.has(r.id)) err(`routes: duplicate id ${r.id}`);
  ids.add(r.id);
  if (!r.ready) err(`routes: ${r.id} has no ready selector`);
  if (!r.fixtures?.length) err(`routes: ${r.id} lists no fixture sets`);
  if (!r.flags?.states) err(`routes: ${r.id} needs flags.states or flags.states:"none" + statesReason`);
  if (r.flags?.states === "none" && !r.flags.statesReason) err(`routes: ${r.id} states:"none" needs statesReason`);
  for (const p of r.flags?.projects ?? []) if (!PROJECT_IDS.includes(p)) err(`routes: ${r.id} unknown project ${p}`);
  for (const s of r.fixtures ?? []) {
    const f = s.startsWith("synthetic/") ? path.join(FIX, `${s}.json`) : path.join(FIX, "sets", `${s}.json`);
    if (!fs.existsSync(f)) err(`routes: ${r.id} references missing fixture set ${s}`);
  }
}

// --- quarantine
try {
  const q = JSON.parse(fs.readFileSync(path.join(ROOT, "quarantine.json"), "utf8"));
  if (!Array.isArray(q)) err("quarantine.json must be an array");
  else for (const e of q) {
    if (!e.check || !e.routeId || !e.reason || !e.expires) err(`quarantine: incomplete entry ${JSON.stringify(e)}`);
    else if (!(Date.parse(e.expires) >= Date.now())) err(`quarantine: expired ${e.check}/${e.routeId} (${e.expires})`);
  }
} catch (e) { err(`quarantine.json unreadable: ${e.message}`); }

// --- baselines parse as {string: number}
const bdir = path.join(ROOT, "baselines");
for (const f of fs.existsSync(bdir) ? fs.readdirSync(bdir) : []) {
  try {
    const b = JSON.parse(fs.readFileSync(path.join(bdir, f), "utf8"));
    if (!b || typeof b !== "object" || Object.values(b).some((v) => typeof v !== "number" && typeof v !== "object")) err(`baselines/${f}: bad schema`);
  } catch (e) { err(`baselines/${f}: ${e.message}`); }
}

// --- fixtures: size + privacy + no own-host strings outside meta.base
let total = 0;
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]) : []);
for (const f of walk(FIX)) {
  const rel = path.relative(FIX, f);
  const st = fs.statSync(f);
  total += st.size;
  if (!f.endsWith(".json")) continue;
  const text = fs.readFileSync(f, "utf8");
  let json;
  try { json = JSON.parse(text); } catch (e) { err(`fixtures/${rel}: invalid JSON`); continue; }
  const isSet = rel.startsWith("sets/");
  if (isSet && st.size > MAX_SET) err(`fixtures/${rel}: ${st.size} bytes > ${MAX_SET}`);
  const { meta, ...rest } = json;
  for (const h of findings(rest, { keys: isSet })) err(`fixtures/${rel}: privacy scrub hit ${h.kind} at ${h.path}`);
  if (/bookofmormon\.online/i.test(JSON.stringify(rest))) err(`fixtures/${rel}: contains an own-host string outside meta.base`);
  if (isSet && JSON.stringify(rest).includes('"synthetic"')) err(`fixtures/${rel}: recorded set contains synthetic marker`);
}
if (total > MAX_TOTAL) err(`fixtures total ${total} bytes > ${MAX_TOTAL}`);

console.log(`ux:lint fixtures ${(total / 1024).toFixed(0)} KB of ${(MAX_TOTAL / 1024 / 1024).toFixed(0)} MB, ${ROUTES.length} routes`);
if (errs.length) { for (const e of errs) console.error(`  lint: ${e}`); console.error(`ux:lint FAILED (${errs.length})`); process.exit(3); }
if (!quiet) console.log("ux:lint ok");
