// Network layer (spec 2.2). In fixture mode NOTHING reaches the network: every request is either
// replayed from a fixture, fulfilled with a placeholder, aborted by the allow/deny table, or
// recorded as an infra failure. Erasable TS only (bin/record.mjs imports this file directly).
import fs from "node:fs";
import path from "node:path";
import type { BrowserContext, Route } from "@playwright/test";
import { keyOf, langOfPath, normalise, rootFields, setSig, denylisted } from "./keys.mjs";

export const FIXTURES_DIR = path.resolve(import.meta.dirname, "..", "fixtures");
const PLACEHOLDER = path.join(FIXTURES_DIR, "assets", "placeholder-1200x800.png");

export interface FixtureEntry {
  key?: string;
  rootFields: string[];
  query?: string;
  status?: number;
  body: unknown;
  /** hand-written entry (matched by root-field set on purpose; never reported as fuzzy) */
  synthetic?: boolean;
}
export interface FixtureSet {
  meta?: Record<string, unknown>;
  entries: FixtureEntry[];
}
export type Variant = "empty" | "error" | "slow";

export interface NetLog {
  replayed: number;
  /** GraphQL requests with no fixture: infra failure (exit 2). */
  misses: string[];
  /** Answered by a shape match (same root fields, different key): report as warn. */
  fuzzy: string[];
  /** Same-origin requests that would have been proxied to the backend and were not mocked: infra. */
  unmocked: string[];
  /** Non-local requests outside the allowlist: infra under UX_ASSERT_NO_EGRESS=1, warn otherwise. */
  egress: string[];
  /** Expected aborts (third-party scripts, /messenger polling). Informational. */
  aborted: string[];
  missingSets: string[];
}

export const newNetLog = (): NetLog => ({ replayed: 0, misses: [], fuzzy: [], unmocked: [], egress: [], aborted: [], missingSets: [] });

const LANGS = "en|es|fr|de|ko|vn|tr|ru|tgl|slv|swe"; // mirrors vite.config.mjs proxy
const PROXIED = new RegExp(`^/(api|fax/(render|text|boxes)|(${LANGS}))(/|$)`);
const GRAPHQL = /^\/graphql(\/[a-z]{2,3})?\/?$/;
// Third parties the app loads that are never wanted in a test (spec 2.2). Aborted by design, not egress.
const THIRD_PARTY = /(clicky|getclicky|google|gstatic|googleapis|facebook|fbcdn|kakao|naver|doubleclick|sentry|cloudflareinsights)/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|avif|gif|svg)(\?|$)/i;

export function loadSet(name: string): FixtureSet | null {
  const file = path.join(FIXTURES_DIR, name.startsWith("synthetic/") ? `${name}.json` : path.join("sets", `${name}.json`));
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

function loadVariant(v: Variant): any {
  try { return JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "variants", `${v}.json`), "utf8")); } catch { return {}; }
}

class Replay {
  byKey = new Map<string, FixtureEntry>();
  bySig = new Map<string, FixtureEntry>();
  add(e: FixtureEntry) {
    if (e.key) this.byKey.set(e.key, e);
    // synthetic entries have no key; they match by root-field set (most recently added wins)
    this.bySig.set(setSig(e.rootFields), e);
  }
}

export interface InstallOpts {
  base: string;
  sets: string[];
  variant?: Variant;
  /** UX_ASSERT_NO_EGRESS=1 */
  assertNoEgress?: boolean;
  log?: NetLog;
}

/**
 * Fixture mode. Returns the NetLog the caller turns into infra/warn rows.
 * Order of `sets` = override order (later wins).
 */
export async function installFixtures(context: BrowserContext, opts: InstallOpts): Promise<NetLog> {
  const log = opts.log ?? newNetLog();
  const baseUrl = new URL(opts.base);
  const replay = new Replay();
  for (const name of opts.sets) {
    const set = loadSet(name);
    if (!set) { log.missingSets.push(name); continue; }
    for (const e of set.entries) replay.add(name.startsWith("synthetic/") ? { ...e, synthetic: true } : e);
  }
  const variant = opts.variant ? loadVariant(opts.variant) : null;

  // Messenger socket: close deterministically so the app lands in its disconnected state.
  await context.routeWebSocket(/\/messenger/, (ws) => { ws.close(); });

  await context.route("**/*", async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.protocol === "data:" || url.protocol === "blob:") return route.fallback();
    const isLocal = url.host === baseUrl.host;

    if (!isLocal) {
      if (req.resourceType() === "image" || IMAGE_EXT.test(url.pathname)) return fulfillPlaceholder(route);
      if (THIRD_PARTY.test(url.host)) { log.aborted.push(url.host); return route.abort("blockedbyclient"); }
      log.egress.push(`${req.method()} ${url.host}${url.pathname}`);
      return route.abort("blockedbyclient");
    }

    if (GRAPHQL.test(url.pathname) && req.method() === "POST") return replayGraphql(route, url, replay, log, variant, opts.variant);
    if (url.pathname.startsWith("/fax/render")) return fulfillPlaceholder(route);
    if (url.pathname.startsWith("/messenger")) { log.aborted.push("/messenger"); return route.abort("blockedbyclient"); }
    if (PROXIED.test(url.pathname) && req.resourceType() !== "document") {
      // Vite preview would proxy this to the backend (prod by default): never let it through.
      log.unmocked.push(`${req.method()} ${url.pathname}`);
      return route.abort("blockedbyclient");
    }
    if (PROXIED.test(url.pathname)) {
      log.unmocked.push(`${req.method()} ${url.pathname} (document)`);
      return route.abort("blockedbyclient");
    }
    return route.fallback(); // static asset / SPA shell from the preview server
  });
  return log;
}

async function fulfillPlaceholder(route: Route) {
  let body: Buffer;
  try { body = fs.readFileSync(PLACEHOLDER); } catch { body = Buffer.alloc(0); }
  return route.fulfill({ status: 200, contentType: "image/png", body });
}

async function replayGraphql(route: Route, url: URL, replay: Replay, log: NetLog, variant: any, variantName?: Variant) {
  let query = "";
  try { query = JSON.parse(route.request().postData() || "{}").query || ""; } catch { /* malformed */ }
  const lang = langOfPath(url.pathname);
  const fields = rootFields(query);
  const key = keyOf(lang, query);
  let entry = replay.byKey.get(key);
  if (!entry) {
    const shape = replay.bySig.get(setSig(fields));
    if (shape && fields.length) { entry = shape; if (!shape.synthetic) log.fuzzy.push(fields.join(",")); }
  }
  if (!entry) {
    log.misses.push(fields.join(",") || "(unparsable query)");
    return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ errors: [{ message: `ux: no fixture for ${fields.join(",")}` }] }) });
  }
  log.replayed++;
  let status = entry.status ?? 200;
  let body: any = entry.body;
  if (variant && variantName) {
    const hit = fields.filter((f) => (variantName === "slow" ? (variant.rootFields || []) : Object.keys(variant)).includes(f));
    if (hit.length) {
      if (variantName === "slow") await new Promise((r) => setTimeout(r, variant.delayMs ?? 2500));
      else if (variantName === "error") { body = variant[hit[0]]; status = 200; }
      else if (variantName === "empty") body = { data: Object.fromEntries(hit.map((f) => [f, variant[f]])) };
    }
  }
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

// ---------------------------------------------------------------------------------------------
// Recording (bin/record.mjs). Live backend; no token is ever attached by the harness.

export interface Recorded { entries: FixtureEntry[]; denied: string[] }

export async function recordFixtures(
  context: BrowserContext,
  // transform runs on every recorded body BEFORE it is stored AND before the page sees it, so the app's
  // follow-up queries are exactly the ones replay will issue (truncating only the stored copy would not).
  opts: { base: string; transform?: (body: any, rootFields: string[]) => any },
): Promise<Recorded> {
  const baseUrl = new URL(opts.base);
  const out: Recorded = { entries: [], denied: [] };
  const seen = new Set<string>();
  await context.route("**/*", async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.host !== baseUrl.host) {
      if (THIRD_PARTY.test(url.host)) return route.abort("blockedbyclient");
      return route.fallback();
    }
    if (!(GRAPHQL.test(url.pathname) && req.method() === "POST")) return route.fallback();
    let query = "";
    try { query = JSON.parse(req.postData() || "{}").query || ""; } catch { /* ignore */ }
    const fields = rootFields(query);
    const bad = denylisted(fields);
    if (bad.length) { out.denied.push(...bad); return route.fallback(); } // served live, never written
    let resp, text;
    try { resp = await route.fetch(); text = await resp.text(); } catch { return route.abort().catch(() => {}); } // context closed mid-flight
    let body: unknown = null;
    try { body = JSON.parse(text); } catch { /* non-JSON: do not record */ }
    const key = keyOf(langOfPath(url.pathname), query);
    if (body !== null && opts.transform) body = opts.transform(body, fields);
    if (body !== null && !seen.has(key)) {
      seen.add(key);
      out.entries.push({ key, rootFields: fields, query: normalise(query), status: resp.status(), body });
    }
    return body !== null ? route.fulfill({ response: resp, body: JSON.stringify(body) }) : route.fulfill({ response: resp, body: text });
  });
  return out;
}
