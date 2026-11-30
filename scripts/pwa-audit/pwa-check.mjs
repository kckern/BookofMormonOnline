// PWA install/offline/layout check (ClickUp 86d0559xu "PWA ready").
// Run against the Next front door so routing matches production:
//   BASE=http://localhost:8200 node scripts/pwa-audit/pwa-check.mjs
// Exits non-zero on any failed check. Screenshots go to OUT (default: a temp dir,
// never the repo — the home page can show community content).
// Playwright lives in frontend/next; override with PLAYWRIGHT_MODULE.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || new URL("../../frontend/next/node_modules/playwright/index.mjs", import.meta.url).href);
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = process.env.BASE || "http://localhost:8200";
const OUT = process.env.OUT || fs.mkdtempSync(path.join(os.tmpdir(), "pwa-check-"));
fs.mkdirSync(OUT, { recursive: true });
const BRAND = "#323b4d";
const UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
let failed = 0;
const check = (ok, label, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

// UA via a launch flag, not just the context option: the context override does
// not reach the service worker, whose fetches would then carry the HeadlessChrome
// UA, which the front door (correctly) classifies as a crawler and serves SSR.
const browser = await chromium.launch({ args: [`--user-agent=${UA}`] });

// 1. Manifest (en + ko) and installability basics.
{
  const ctx = await browser.newContext({ userAgent: UA });
  for (const [host, name] of [[null, "Book of Mormon Online"], ["xn--289a67xla.kr", "몰몬경·KR"]]) {
    const r = await ctx.request.get(BASE + "/manifest.json", { headers: host ? { "x-forwarded-host": host } : {} });
    const m = await r.json().catch(() => null);
    const tag = host || "en";
    check(r.status() === 200 && /manifest\+json/.test(r.headers()["content-type"] || ""), `manifest[${tag}] served as application/manifest+json`);
    if (!m) continue;
    check(m.name === name, `manifest[${tag}] name`, m.name);
    check(m.theme_color === BRAND && m.background_color === BRAND, `manifest[${tag}] theme/background = logo field ${BRAND}`, `${m.theme_color} / ${m.background_color}`);
    check(m.display === "standalone" && m.start_url === "/" && m.scope === "/" && m.id === "/" && !!m.short_name, `manifest[${tag}] display/start_url/scope/id/short_name`);
    const has = (size, purpose) => m.icons.some((i) => i.sizes === size && i.purpose === purpose);
    check(has("192x192", "any") && has("512x512", "any") && has("192x192", "maskable") && has("512x512", "maskable"), `manifest[${tag}] icons 192/512 any+maskable`);
    for (const icon of m.icons) {
      const ir = await ctx.request.get(BASE + icon.src);
      check(ir.status() === 200 && /image\/png/.test(ir.headers()["content-type"] || ""), `icon ${icon.src}`, String(ir.status()));
    }
  }
  const at = await ctx.request.get(BASE + "/icons/apple-touch-icon.png");
  check(at.status() === 200, "apple-touch-icon 200");
  const sw = await ctx.request.get(BASE + "/sw.js");
  check(/no-store/.test(sw.headers()["cache-control"] || ""), "/sw.js served no-store", sw.headers()["cache-control"]);
  await ctx.close();
}

// 2. Service worker: registers, navigations stay network-first, offline fallback.
{
  const ctx = await browser.newContext({ userAgent: UA, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(BASE + "/about", { waitUntil: "load" });
  const head = await page.evaluate(() => ({
    manifest: document.querySelector('link[rel="manifest"]')?.getAttribute("href"),
    theme: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
    apple: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href"),
  }));
  check(head.manifest === "/manifest.json" && head.theme === BRAND && !!head.apple, "app shell links manifest + theme-color + apple-touch-icon", JSON.stringify(head));
  const scope = await page.evaluate(async () => {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 15000))]);
    return reg ? reg.scope : null;
  });
  check(!!scope, "service worker registers and activates", scope || "");
  await page.reload({ waitUntil: "load" }); // now controlled
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
  check(controlled, "page is controlled by the service worker");
  // Network-first: a controlled navigation must reach the server (marker header
  // from the front door), and the cache must hold no navigation HTML but offline.html.
  const nav = await page.goto(BASE + "/contents", { waitUntil: "load" });
  check(nav.fromServiceWorker() && nav.headers()["x-bom-render-mode"] === "cra", "controlled navigation is fetched from network via SW and gets the app (cra), not SSR", `fromSW=${nav.fromServiceWorker()} mode=${nav.headers()["x-bom-render-mode"]}`);
  const cached = await page.evaluate(async () => {
    const out = [];
    for (const k of await caches.keys()) {
      const c = await caches.open(k);
      for (const req of await c.keys()) {
        const res = await c.match(req);
        out.push({ url: new URL(req.url).pathname, type: res.headers.get("content-type") || "" });
      }
    }
    return out;
  });
  const html = cached.filter((e) => /text\/html/.test(e.type));
  check(html.length === 1 && html[0].url === "/offline.html", "only HTML in cache is /offline.html (no app/SSR shell)", JSON.stringify(html));
  check(!cached.some((e) => /^\/(graphql|api|en|ko)(\/|$)/.test(e.url)), "no API responses cached", cached.map((e) => e.url).join(","));
  await ctx.setOffline(true);
  await page.goto(BASE + "/people", { waitUntil: "load" }).catch(() => {});
  const offline = await page.evaluate(() => ({ marker: document.documentElement.hasAttribute("data-bom-offline"), h1: document.querySelector("h1")?.textContent, bg: getComputedStyle(document.body).backgroundColor }));
  await page.screenshot({ path: `${OUT}/offline-412x915.png` });
  check(offline.marker, "offline navigation shows the offline page", JSON.stringify(offline));
  // The offline page reloads itself on the 'online' event.
  await ctx.setOffline(false);
  await page.waitForURL(BASE + "/people").catch(() => {});
  await page.waitForFunction(() => !document.documentElement.hasAttribute("data-bom-offline"), null, { timeout: 15000 }).catch(() => {});
  check(!(await page.evaluate(() => document.documentElement.hasAttribute("data-bom-offline"))), "back online, the offline page reloads into the live app");
  await ctx.close();
}

// 3. Loading icon centred at 375x667 and 412x915; no horizontal overflow at 375.
for (const [w, h] of [[375, 667], [412, 915]]) {
  const ctx = await browser.newContext({ userAgent: UA, viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  // Withhold the About view's data so its <Loader /> (the default page loader) stays up.
  await page.route(/\/(en|ko|graphql)(\/|$|\?)/, async (r) => {
    const body = r.request().postData() || "";
    if (/about/i.test(body)) return; // never answered while we measure
    return r.continue();
  });
  await page.goto(BASE + "/about", { waitUntil: "domcontentloaded" });
  const el = await  page.waitForSelector(".loadBar img + .loadbar", { timeout: 20000 }).catch(() => null);
  if (!el) { check(false, `loader visible at ${w}x${h}`); } else {
    await page.waitForTimeout(400);
    const g = await page.evaluate(() => {
      const box = document.querySelector(".loadBar.loadBarCentered") || document.querySelector(".loadBar");
      const logo = box.querySelector("img").getBoundingClientRect();
      const bar = box.querySelector(".loadbar").getBoundingClientRect();
      const header = document.querySelector(".navbar, header, .app-shell-header")?.getBoundingClientRect();
      // the visible bar occupies y 37..63 of the 100-unit SVG
      const artTop = logo.top, artBottom = bar.top + bar.height * 0.63;
      return { cx: (logo.left + logo.right) / 2, cy: (artTop + artBottom) / 2, vw: document.documentElement.clientWidth, vh: innerHeight, headerBottom: header ? header.bottom : 0 };
    });
    await page.screenshot({ path: `${OUT}/loader-${w}x${h}.png` });
    check(Math.abs(g.cx - g.vw / 2) <= 2, `loader horizontally centred at ${w}x${h}`, `cx=${g.cx.toFixed(1)} vw/2=${g.vw / 2}`);
    check(Math.abs(g.cy - g.vh / 2) <= 0.05 * g.vh, `loader vertically centred at ${w}x${h}`, `cy=${g.cy.toFixed(1)} vh/2=${g.vh / 2}`);
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
  if (w === 375) {
    await page.goto(BASE + "/", { waitUntil: "networkidle" }).catch(() => {});
    await page.waitForTimeout(2500);
    const ov = await page.evaluate(() => ({ vw: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth }));
    await page.screenshot({ path: `${OUT}/home-375x667.png` });
    check(ov.sw <= ov.vw && ov.bw <= ov.vw, "no horizontal overflow on home at 375px", JSON.stringify(ov));
  }
  await ctx.close();
}

await browser.close();
console.log(`\nscreenshots: ${OUT}`);
console.log(failed ? `${failed} check(s) FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
