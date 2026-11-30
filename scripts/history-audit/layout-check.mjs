// History layout regression harness. Usage: node layout-check.mjs [base] [--max-cls=0.1]
// For every History page at desktop (1440) and phone (390): records layout shifts
// (PerformanceObserver) and fails if CLS exceeds the threshold; also asserts page
// structure (grid present, no empty columns for small groups, time-grouped feeds
// flow continuously so only the last row may be short, card tops aligned across a
// row (flow, packs and grids), packed headings that wrap don't push their cards
// down, subject-page cards in printed-date order, every jump-bar link has a target,
// no "Invalid date" chips) and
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
  ["/history/reception", ".historySourceCard"],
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
    const r = await p.evaluate(() => {
      const cards = (root) => [...root.querySelectorAll(".historySourceCard:not(.hx-skel-card)")];
      // Rows of cards inside a container: cards whose boxes overlap vertically share
      // a row; within a row every top must match (±1px) or the row is misaligned.
      const rowsOf = (els) => {
        const rows = [];
        for (const el of els) {
          const b = el.getBoundingClientRect();
          const row = rows.find((rw) => b.top < rw.bottom - 1 && b.bottom > rw.top + 1);
          if (row) row.items.push(b);
          else rows.push({ top: b.top, bottom: b.bottom, items: [b] });
        }
        return rows;
      };
      const misaligned = [];
      for (const c of document.querySelectorAll(".hx-flow, .hx-pack, .hx-grid, .witness-source-decades")) {
        for (const rw of rowsOf(cards(c).filter((el) => el.closest(".hx-flow, .hx-pack, .hx-grid, .witness-source-decades") === c || c.matches(".hx-pack")))) {
          const tops = rw.items.map((b) => Math.round(b.top));
          if (Math.max(...tops) - Math.min(...tops) > 1) misaligned.push(tops.join("/"));
        }
      }
      // Time flow: only the last row may have fewer cards than the flow has columns.
      const flow = document.querySelector(".hx-flow");
      let shortRows = 0;
      if (flow) {
        const cols = getComputedStyle(flow).gridTemplateColumns.split(" ").length;
        const rows = rowsOf(cards(flow));
        shortRows = rows.slice(0, -1).filter((rw) => rw.items.length < cols).length;
      }
      // Printed dates on a subject page must be non-decreasing (Joseph Smith).
      const chips = [...document.querySelectorAll(".single-witnesses .hx-grid .dateChip")].map((c) => c.textContent.trim());
      const year = (t) => Number((/\d{4}/.exec(t) || [0])[0]);
      const dateOrderBreaks = location.pathname === "/history/joseph-smith" ? chips.filter((t, i) => i && year(t) < year(chips[i - 1])).length : 0;
      return {
        cls: window.__cls,
        hScroll: document.documentElement.scrollWidth - innerWidth,
        grids: [...document.querySelectorAll(".hx-grid")].map((g) => [g.dataset.n, g.children.length]),
        // date chips must never print the parser's failure text
        invalidDates: document.body.innerText.includes("Invalid date"),
        flow: !!flow,
        shortRows,
        misaligned,
        dateOrderBreaks,
        deadJumps: [...document.querySelectorAll(".hx-jump-link")].filter((a) => !document.getElementById(a.getAttribute("href").slice(1))).length,
        loadingText: /Loading sources/.test(document.body.innerText),
      };
    });
    // translation's sparse decades (1860s alone, 1890s pairs, 1920s–1990s singles)
    // flow into shared rows instead of stranding rows of empty columns
    const flowOk = path !== "/history/translation" || (r.flow && r.shortRows === 0);
    const ok =
      r.cls <= max && r.hScroll <= 1 && !r.invalidDates && flowOk && !r.misaligned.length && !r.dateOrderBreaks &&
      !r.deadJumps && !r.loadingText && r.grids.every(([n, kids]) => Number(n) === Math.min(kids, 3));
    console.log(`${ok ? "ok  " : "FAIL"} ${vn.padEnd(7)} ${path.padEnd(34)} CLS ${r.cls.toFixed(3)} hscroll ${r.hScroll}${r.misaligned.length ? " misaligned " + r.misaligned.slice(0, 3).join(",") : ""}`);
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
  await p.waitForSelector("#popUp.historycard #my-tab-content h3", { timeout: 25000 });
  // finished document chrome: paper header (not the old #666 bar), gold top rule,
  // controls inside the header rather than tabs hanging above it
  const chrome = await p.evaluate(() => {
    const pu = document.querySelector("#popUp.historycard");
    const head = pu.querySelector(".card-header");
    const ctl = pu.querySelector(".source_tabs .close").getBoundingClientRect();
    const hb = head.getBoundingClientRect();
    return { headBg: getComputedStyle(head).backgroundColor, top: getComputedStyle(pu).borderTopColor, inside: ctl.top >= hb.top && ctl.bottom <= hb.bottom };
  });
  const chromeOk = chrome.headBg !== "rgb(102, 102, 102)" && /rgb\(201, 162, 75\)/.test(chrome.top) && chrome.inside;
  console.log(`${chromeOk ? "ok  " : "FAIL"} document chrome ${JSON.stringify(chrome)}`);
  if (!chromeOk) failures.push("document chrome");
  const doc = crumb.includes("The Lost 116 Pages") && crumb.includes("More on this narrative") && /rgb\(201, 162, 75\)/.test(quote || "");
  console.log(`${doc ? "ok  " : "FAIL"} document view: crumb "${crumb.replace(/\n/g, " | ")}", gold quote rule ${quote}`);
  if (!doc) failures.push("document view");
  await c.close();
}
await b.close();
if (failures.length) { console.error("\nFAILURES:\n" + failures.join("\n")); process.exit(1); }
console.log("\nall History layout checks passed");
