// Read / Study / Theater / Map / Timeline / Discover layout regression harness.
// Usage: node layout-check.mjs [base] [--max-cls=0.1] [--shots=DIR]
// For each surface at desktop (1440) and phone (390), light and dark: records layout
// shifts (PerformanceObserver) and fails above the threshold, fails on horizontal
// scroll, and asserts the fixes from the 2026-11-30 read-theater audit:
//   - /read/1-nephi/1 (book + chapter form) loads the chapter and canonicalizes the URL
//     instead of sitting on its skeleton forever
//   - the phone Read header is one row (◀ title ▶), not three stacked rows
//   - the dark chapter grid has no light fill showing after the last chapter
//   - the page canvas (html) is the panel colour, never the old slate blue #323b4d
//   - the /map canvas around the map image is neutral gray, not slate blue
//   - Theater's Illustrations panel shows a poster before Play (not a black void)
//   - at "/" the bottom bar lights Discover when Discover is showing
//   - /timeline is the legacy Leaflet view (the grid timeline was pulled on purpose)
//   - Study deeplinks (/lehites/1, nested quote /lehites/79) render the target row open
//     on the first paint: layout shift must stay under 0.02 (it was ~0.13 on phones when
//     the campaign expanded the row ~1.5s after the sections rendered)
// Needs the frontend dev/prod server up; uses the Next package's playwright.
const { chromium } = await import(new URL("../../frontend/next/node_modules/playwright/index.mjs", import.meta.url).href);
const base = process.argv.find((a) => a.startsWith("http")) || "http://localhost:8201";
const max = Number((process.argv.find((a) => a.startsWith("--max-cls=")) || "--max-cls=0.1").split("=")[1]);
const SHOTS = (process.argv.find((a) => a.startsWith("--shots=")) || "").split("=")[1] || "";
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
// [path, ready selector, extra settle ms]
const PAGES = [
  ["/", ".bottom-nav-item.active, .sidebar", 3000],
  ["/read/1.nephi.1", ".read-scripture", 2500],
  ["/read/1-nephi/1", ".read-scripture", 2500],
  ["/read/alma.32/21", ".read-scripture", 2500],
  ["/lehites/1", ".narration_item", 4000],
  ["/lehites/79", ".narration_item", 4000],
  ["/theater/lehites/1", ".theater-main-panel", 3000],
  ["/map", "#map canvas", 2500],
  ["/timeline", "#timeline.leaflet-container", 2500],
];
// Study deeplinks get a stricter limit than --max-cls: the deeplinked rows are open
// in the same commit as the sections (pageLanding.deeplinkOpenSlugs), so nothing
// should move afterwards. Was ~0.13 on phones / 0.044 desktop before that fix.
const STUDY_DEEPLINKS = { "/lehites/1": ["lehites/1"], "/lehites/79": ["lehites/78", "lehites/79"] };
const STUDY_MAX_CLS = 0.02;
const VIEWPORTS = [["desktop", { width: 1440, height: 900 }, false], ["phone", { width: 390, height: 844 }, true]];
const failures = [];
const b = await chromium.launch();
for (const [path, ready, settle] of PAGES) {
  for (const [vn, vp, touch] of VIEWPORTS) {
    for (const scheme of ["light", "dark"]) {
      const c = await b.newContext({ viewport: vp, userAgent: UA, hasTouch: touch, isMobile: touch, colorScheme: scheme, serviceWorkers: "block" });
      const p = await c.newPage();
      await p.addInitScript(() => {
        window.__cls = 0;
        new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
      });
      await p.goto(base + path, { waitUntil: "commit" });
      let readyOk = true;
      await p.waitForSelector(ready, { timeout: 60000 }).catch(() => { readyOk = false; });
      await p.waitForTimeout(settle);
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${vn}-${scheme}-${path.replace(/\W+/g, "_") || "root"}.png` });
      const r = await p.evaluate(() => {
        const rgb = (el) => (el ? getComputedStyle(el).backgroundColor : null);
        const slate = (c) => /rgb\(50, 59, 77\)/.test(c || "");
        // "blue-ish" = blue channel clearly above red (the old #6b7d91 / #22303c)
        const bluish = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c || ""); return !!m && +m[3] - +m[1] > 12; };
        const nav = document.querySelector(".read-header-nav");
        let headerRows = null;
        if (nav) {
          const kids = [...nav.children].filter((k) => k.getBoundingClientRect().height > 0);
          const mids = kids.map((k) => { const bb = k.getBoundingClientRect(); return bb.top + bb.height / 2; });
          headerRows = Math.max(...mids) - Math.min(...mids) < 12 ? 1 : kids.length;
        }
        const img = document.querySelector(".theater-image-panel .img-element-container");
        return {
          cls: window.__cls,
          url: location.pathname,
          hScroll: document.documentElement.scrollWidth - innerWidth,
          htmlBg: rgb(document.documentElement),
          slateCanvas: slate(rgb(document.documentElement)),
          verses: document.querySelectorAll(".read-scripture").length,
          headerRows,
          gridBg: rgb(document.querySelector(".chapter-nav")),
          mapBg: rgb(document.getElementById("map")),
          posterOpacity: img ? Number(getComputedStyle(img).opacity) : null,
          bottomActive: document.querySelector(".bottom-nav-item.active")?.innerText.trim() || null,
          leaflet: !!document.querySelector("#timeline.leaflet-container"),
          mapBluish: bluish(rgb(document.getElementById("map"))),
          openRows: [...document.querySelectorAll(".refheader[aria-expanded='true']")].map((a) => a.closest("[textid]")?.getAttribute("textid")),
        };
      });
      const deeplinkRows = STUDY_DEEPLINKS[path];
      const clsMax = deeplinkRows ? Math.min(max, STUDY_MAX_CLS) : max;
      const problems = [];
      if (!readyOk) problems.push(`never showed ${ready}`);
      if (r.cls > clsMax) problems.push(`CLS ${r.cls.toFixed(3)}`);
      if (r.hScroll > 1) problems.push(`hscroll ${r.hScroll}`);
      if (r.slateCanvas) problems.push(`slate canvas ${r.htmlBg}`);
      if (path.startsWith("/read")) {
        if (!r.verses) problems.push("no verses");
        if (path === "/read/1-nephi/1" && r.url !== "/read/1.nephi.1") problems.push(`not canonicalized: ${r.url}`);
        if (vn === "phone" && r.headerRows !== 1) problems.push(`phone header ${r.headerRows} rows`);
        if (scheme === "dark" && r.gridBg) {
          const m = /rgb\((\d+)/.exec(r.gridBg);
          if (m && +m[1] > 120) problems.push(`light chapter grid fill ${r.gridBg} in dark`);
        }
      }
      if (path === "/map" && r.mapBluish) problems.push(`blue map canvas ${r.mapBg}`);
      if (path.startsWith("/theater") && vn === "desktop" && r.posterOpacity !== 1) problems.push(`illustrations poster opacity ${r.posterOpacity}`);
      if (path === "/" && vn === "phone" && r.bottomActive === "Study" && !r.verses) problems.push("bottom bar lights Study over Discover");
      if (deeplinkRows) {
        const missing = deeplinkRows.filter((t) => !r.openRows.includes(t));
        if (missing.length) problems.push(`deeplinked rows not open: ${missing.join(", ")}`);
      }
      if (path === "/timeline" && !r.leaflet) problems.push("timeline is not the legacy Leaflet view");
      const limitNote = clsMax !== max ? ` (limit ${clsMax})` : "";
      console.log(`${problems.length ? "FAIL" : "ok  "} ${vn.padEnd(7)} ${scheme.padEnd(5)} ${path.padEnd(20)} CLS ${r.cls.toFixed(3)}${limitNote}${problems.length ? "  " + problems.join("; ") : ""}`);
      if (problems.length) failures.push(`${vn} ${scheme} ${path}: ${problems.join("; ")}`);
      await c.close();
    }
  }
}
await b.close();
if (failures.length) { console.error("\nFAILURES:\n" + failures.join("\n")); process.exit(1); }
console.log("\nall read/theater layout checks passed");
