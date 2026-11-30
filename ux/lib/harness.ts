// openRoute(): the one way a check gets a page in a known state (spec 3.2, 3.3).
import type { BrowserContext, Page } from "@playwright/test";
import type { UxProject } from "../matrix.ts";
import type { UxRoute } from "../routes.ts";
import { installFixtures, newNetLog, type NetLog, type Variant } from "./network.ts";
import { installObservers, seedTheme, seedRandom, injectFault } from "./observers.ts";
import { loadBaseline } from "./baseline.ts";

// The only settle windows in the suite (spec section 8.4): measurement only, never a ready signal.
export const SETTLE_MS = 1000;
export const CLS_WINDOW_MS = 3000;
export const RANDOM_SEED = 20261201; // shared with bin/record.mjs: same seed => same query set
export const CLOCK_TIME = "2026-12-01T15:00:00-07:00";

export const BASE = process.env.UX_BASE || "http://localhost:8299";
export const MODE: "fixture" | "live" = process.env.UX_MODE === "live" ? "live" : "fixture";
export const UPDATE_BASELINE = process.env.UX_UPDATE_BASELINE === "1";
export const ASSERT_NO_EGRESS = process.env.UX_ASSERT_NO_EGRESS === "1";

export interface Opened {
  net: NetLog;
  ready: boolean;
  readyMs: number;
  theme: string | null;
  pageErrors: string[];
  consoleErrors: string[];
  httpErrors: string[];
}

// Browser-side noise that is the harness's own doing (aborted third parties, closed socket).
const HARNESS_NOISE = /ERR_BLOCKED_BY_CLIENT|ERR_FAILED/;

export async function openRoute(
  page: Page,
  context: BrowserContext,
  route: UxRoute,
  project: UxProject,
  opts: { variant?: Variant; settle?: boolean } = {},
): Promise<Opened> {
  const net = newNetLog();
  const out: Opened = { net, ready: false, readyMs: 0, theme: null, pageErrors: [], consoleErrors: [], httpErrors: [] };

  await context.addInitScript(installObservers);
  await context.addInitScript(seedTheme, project.theme === "dark");
  if (MODE === "fixture") await context.addInitScript(seedRandom, RANDOM_SEED);
  if (MODE === "fixture") {
    await installFixtures(context, { base: BASE, sets: route.fixtures, variant: opts.variant, assertNoEgress: ASSERT_NO_EGRESS, log: net });
  }
  if (process.env.UX_FAULT) await context.addInitScript(injectFault, process.env.UX_FAULT);
  if (route.flags?.clock) await page.clock.install({ time: new Date(CLOCK_TIME) });

  page.on("pageerror", (e) => out.pageErrors.push(String(e).slice(0, 300)));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (HARNESS_NOISE.test(t)) return;
    out.consoleErrors.push(t.slice(0, 300));
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && new URL(r.url()).host === new URL(BASE).host) out.httpErrors.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });

  const t0 = Date.now();
  await page.goto(BASE + route.path, { waitUntil: "commit" });
  try {
    await page.locator(route.ready).first().waitFor({ state: "visible", timeout: MODE === "live" ? 60_000 : 30_000 });
    out.ready = true;
  } catch { out.ready = false; }
  out.readyMs = Date.now() - t0;
  if (out.ready && opts.settle !== false) await page.waitForTimeout(SETTLE_MS);
  out.theme = await page.evaluate(() => document.documentElement.dataset.theme ?? null).catch(() => null);
  return out;
}

/** Infra problems the network layer observed (spec 3.5 exit 2) plus warnings. */
export function netProblems(net: NetLog): { infra: string[]; warn: string[] } {
  const infra: string[] = [];
  const warn: string[] = [];
  if (net.missingSets.length) infra.push(`missing fixture set(s): ${[...new Set(net.missingSets)].join(", ")}`);
  if (net.misses.length) infra.push(`no fixture for ${[...new Set(net.misses)].join(" | ")}`);
  if (net.unmocked.length) infra.push(`unmocked same-origin request(s): ${[...new Set(net.unmocked)].join(", ")}`);
  if (net.egress.length) {
    const msg = `non-local request(s) blocked: ${[...new Set(net.egress)].slice(0, 5).join(", ")}`;
    (ASSERT_NO_EGRESS ? infra : warn).push(msg);
  }
  if (net.fuzzy.length) warn.push(`fuzzy-fixture: ${[...new Set(net.fuzzy)].join(" | ")}`);
  return { infra, warn };
}

export const baselineKey = (routeId: string, project: string) => `${routeId}.${project}`;
export { loadBaseline };
