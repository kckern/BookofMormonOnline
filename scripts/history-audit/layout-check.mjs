// History layout regression harness. Usage: node layout-check.mjs [base] [--max-cls=0.1]
// For every History page at desktop (1440) and phone (390): records layout shifts
// (PerformanceObserver) and fails if CLS exceeds the threshold; also asserts page
// structure (grid present, no empty columns for small groups, sparse groups packed
// into shared rows, no "Invalid date" chips) and
// walks the document view (open a card → crumb, "More…" link, Next swaps the doc).
// Needs the frontend dev/prod server up; uses the Next package's playwright.
const { chromium } = await import(new URL("../../frontend/next/node_modules/playwright/index.mjs", import.meta.url).href);
const base = process.argv.find((a) => a.startsWith("http")) || "http://localhost:8201";
const max = Number((process.argv.find((a) => a.startsWith("--max-cls=")) || "--max-cls=0.1").split("=")[1]);
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const PAGES = [
  ["/history", ".historyHub"],
  ["/history/lost-116-pages", ".historySourceCard"],
  ["/history/translation", ".historySourceCard"],
  ["/history/reception/1835", ".historySourceCard"],
  ["/history/joseph-smith", ".historySourceCard"],
  ["/history/witnesses", ".witness"],
  ["/history/witnesses/david-whitmer", ".historySourceCard"],
  ["/history/1820s-ny-pa", ".hx-empty"],
];
const VIEWPORTS = [["desktop", { width: 1440, height: 900 }, false], ["phone", { width: 390, height: 844 }, true]];
const SHOTS = (process.argv.find((a) => a.startsWith("--shots=")) || "").split("=")[1] || "";
const failures = [];
const b = await chromium.launch();
for (const [path, ready] of PAGES) {
  for (const [vn, vp, touch] of VIEWPORTS) {
    const c = await b.newContext({ viewport: vp, userAgent: UA, hasTouch: touch, isMobile: touch });
    const p = await c.newPage();
    await p.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    });
    await p.goto(base + path, { waitUntil: "commit" });
    await p.waitForSelector(ready, { timeout: 60000 });
    await p.waitForTimeout(4000);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/${vn}-${path.replace(/\W+/g, "_")}.png`, fullPage: false });
    const r = await p.evaluate(() => ({
      cls: window.__cls,
      hScroll: document.documentElement.scrollWidth - innerWidth,
      grids: [...document.querySelectorAll(".hx-grid")].map((g) => [g.dataset.n, g.children.length]),
      // date chips must never print the parser's failure text
      invalidDates: document.body.innerText.includes("Invalid date"),
      packs: document.querySelectorAll(".hx-pack").length,
    }));
    // translation's sparse tail decades (1920s/1930s/1940s/1990s: 1 source each)
    // must share rows instead of stranding full-width rows of empty space
    const packOk = !(path === "/history/translation" && vn === "desktop") || r.packs > 0;
    const ok = r.cls <= max && r.hScroll <= 1 && !r.invalidDates && packOk && r.grids.every(([n, kids]) => Number(n) === Math.min(kids, 3));
    console.log(`${ok ? "ok  " : "FAIL"} ${vn.padEnd(7)} ${path.padEnd(34)} CLS ${r.cls.toFixed(3)} hscroll ${r.hScroll}`);
    if (!ok) failures.push(`${vn} ${path} ${JSON.stringify(r)}`);
    await c.close();
  }
}
// Document view walk (desktop popup).
{
  const c = await b.newContext({ viewport: VIEWPORTS[0][1], userAgent: UA });
  const p = await c.newPage();
  await p.goto(base + "/history/lost-116-pages", { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".historySourceCard", { timeout: 60000 });
  await p.click(".historySourceCard >> nth=0");
  await p.waitForSelector(".hx-doccontext", { timeout: 20000 });
  const crumb = await p.innerText(".hx-doccontext");
  const title1 = await p.innerText("#my-tab-content h3");
  const quote = await p.evaluate(() => { const q = document.querySelector(".historyPopupQuote"); return q ? getComputedStyle(q).borderLeftColor : null; });
  await p.click(".hx-doccontext-step a >> text=Next");
  await p.waitForFunction((t) => document.querySelector("#my-tab-content h3")?.innerText !== t, title1, { timeout: 25000 });
  const doc = crumb.includes("The Lost 116 Pages") && crumb.includes("More on this narrative") && /rgb\(201, 162, 75\)/.test(quote || "");
  console.log(`${doc ? "ok  " : "FAIL"} document view: crumb "${crumb.replace(/\n/g, " | ")}", gold quote rule ${quote}`);
  if (!doc) failures.push("document view");
  await c.close();
}
await b.close();
if (failures.length) { console.error("\nFAILURES:\n" + failures.join("\n")); process.exit(1); }
console.log("\nall History layout checks passed");
