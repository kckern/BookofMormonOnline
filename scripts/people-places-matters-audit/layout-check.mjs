// People / Places / Matters layout regression harness.
// Usage: node layout-check.mjs [base] [--max-cls=0.1] [--shots=DIR]
// Fresh browser context per page (no stored label dictionary, the cold first visit),
// desktop 1440 + phone 390, light + dark. Asserts:
//   - CLS under the threshold (the filter chips used to grow 5px when the labels
//     landed and push every card down: CLS 0.08-0.12) and no horizontal scroll;
//   - index pages: card art is lazy (only cards near the screen request their
//     picture, so the first screen fills first), a pending card shows the
//     placeholder tone rather than a hollow white/black box, and the first card's
//     picture is painted within the wait;
//   - index pages, dark: affiliation/occupant badges and the Places "Old World"
//     strip are readable (text/background contrast >= 3);
//   - entity pages: no literal "<sup>" in the prose; on desktop the long lists
//     (related items, references) run full width under the prose instead of
//     down a rail far past it; dark related-item cards are dark with readable
//     names; dark scripture chips are readable.
// Needs the frontend dev/prod server up; uses the Next package's playwright.
const { chromium } = await import(new URL("../../frontend/next/node_modules/playwright/index.mjs", import.meta.url).href);
const base = process.argv.find((a) => a.startsWith("http")) || "http://localhost:8201";
const max = Number((process.argv.find((a) => a.startsWith("--max-cls=")) || "--max-cls=0.1").split("=")[1]);
const SHOTS = (process.argv.find((a) => a.startsWith("--shots=")) || "").split("=")[1] || "";
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const INDEXES = [["/people", ".peopleList .card"], ["/places", ".PlaceList .card"], ["/matters", ".MatterList .card"]];
const ENTITIES = ["/people/nephi1", "/places/zarahemla", "/matters/lehis-bed"];
const VIEWPORTS = [["desktop", { width: 1440, height: 900 }, false], ["phone", { width: 390, height: 844 }, true]];
const SCHEMES = ["light", "dark"];

// Shared in-page helpers (stringified into evaluate).
const HELPERS = `
  const rgb = (s) => (s.match(/[\\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  // effective background: first non-transparent ancestor background
  const bgOf = (el) => { for (let n = el; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c.length < 4 || c[3] > 0.5)) return c.slice(0, 3); } return [255, 255, 255]; };
`;

const failures = [];
const b = await chromium.launch();
const open = async (path, vp, touch, scheme) => {
  const c = await b.newContext({ viewport: vp, userAgent: UA, hasTouch: touch, isMobile: touch, colorScheme: scheme, serviceWorkers: "block" });
  const p = await c.newPage();
  await p.addInitScript(() => {
    window.__cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
  });
  await p.goto(base + path, { waitUntil: "commit" });
  return [c, p];
};
const report = (ok, tag, detail, data) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${tag.padEnd(34)} ${detail}`);
  if (!ok) failures.push(`${tag} ${JSON.stringify(data)}`);
};

for (const [path, ready] of INDEXES) {
  for (const [vn, vp, touch] of VIEWPORTS) {
    for (const scheme of SCHEMES) {
      const [c, p] = await open(path, vp, touch, scheme);
      await p.waitForSelector(ready, { timeout: 60000 });
      await p.waitForTimeout(6000);
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${vn}-${scheme}-${path.replace(/\W+/g, "_")}.png` });
      const r = await p.evaluate(`(() => { ${HELPERS}
        const imgs = [...document.querySelectorAll(".cardImage")];
        const painted = imgs.filter((e) => getComputedStyle(e).backgroundImage !== "none");
        const pending = imgs.filter((e) => getComputedStyle(e).backgroundImage === "none");
        const ph = pending[0] ? rgb(getComputedStyle(pending[0]).backgroundColor) : null;
        const badges = [...document.querySelectorAll(".peopleList .IdBadge, .PlaceList .IdBadge")].slice(0, 30);
        const badgeMin = Math.min(99, ...badges.map((x) => contrast(rgb(getComputedStyle(x).color), bgOf(x))));
        const loc = document.querySelector(".PlaceList .placeInfo div.location");
        return {
          cls: window.__cls,
          hScroll: document.documentElement.scrollWidth - innerWidth,
          cards: imgs.length,
          painted: painted.length,
          firstPainted: !!imgs[0] && getComputedStyle(imgs[0]).backgroundImage !== "none",
          placeholder: ph,
          badgeMin: +badgeMin.toFixed(2),
          locContrast: loc ? +contrast(rgb(getComputedStyle(loc).color), bgOf(loc)).toFixed(2) : null,
        };
      })()`);
      // placeholder must be a visible tone: not white, not transparent, not page black
      const phOk = !r.placeholder || (r.placeholder.length >= 3 && (r.placeholder[3] ?? 1) > 0.5 && lum(r.placeholder) < 0.9 && lum(r.placeholder) > 0.015);
      const lazyOk = r.cards < 100 || r.painted < r.cards * 0.5;
      const readOk = r.badgeMin >= 3 && (r.locContrast == null || r.locContrast >= 3);
      const ok = r.cls <= max && r.hScroll <= 1 && r.firstPainted && lazyOk && phOk && readOk;
      report(ok, `${vn} ${scheme} ${path}`, `CLS ${r.cls.toFixed(3)} painted ${r.painted}/${r.cards} badge ${r.badgeMin} loc ${r.locContrast}`, r);
      await c.close();
    }
  }
}

for (const path of ENTITIES) {
  for (const [vn, vp, touch] of VIEWPORTS) {
    for (const scheme of SCHEMES) {
      const [c, p] = await open(path, vp, touch, scheme);
      await p.waitForSelector(".entity-page .ppbody", { timeout: 60000 });
      await p.waitForTimeout(3000);
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${vn}-${scheme}-${path.replace(/\W+/g, "_")}.png`, fullPage: true });
      const r = await p.evaluate(`(() => { ${HELPERS}
        const body = document.querySelector(".entity-page .bodytext");
        const prose = [...body.children].filter((e) => !e.matches(".entity-name"));
        const proseBottom = Math.max(...prose.map((e) => e.getBoundingClientRect().bottom), body.querySelector(".entity-name").getBoundingClientRect().bottom);
        const xrels = document.querySelector(".entity-page .refbox > .xrels");
        const refs = document.querySelector(".entity-page .refbox > ol.reference-list");
        const lists = [xrels, refs].filter(Boolean).map((e) => e.getBoundingClientRect());
        const bodyBox = body.getBoundingClientRect();
        const card = document.querySelector(".entity-page .xrels .xrel");
        const name = card && card.querySelector(".xrel-name");
        const chip = document.querySelector(".entity-page a.scripture_link");
        return {
          cls: window.__cls,
          hScroll: document.documentElement.scrollWidth - innerWidth,
          rawSup: /<sup>/i.test(body.innerText),
          // lists start at the prose's left edge and are wider than the prose column
          listsFullWidth: lists.every((l) => Math.abs(l.left - bodyBox.left) <= 2 && l.width > bodyBox.width),
          // and begin no more than one screen after the prose ends (they used to trail
          // 1,000-1,500px down a narrow rail beside empty paper)
          listsNearProse: lists.every((l) => l.top - proseBottom < 700),
          cardBg: card ? +lum(bgOf(card)).toFixed(3) : null,
          nameContrast: name ? +contrast(rgb(getComputedStyle(name).color), bgOf(name)).toFixed(2) : null,
          chipContrast: chip ? +contrast(rgb(getComputedStyle(chip).color), bgOf(chip)).toFixed(2) : null,
        };
      })()`);
      const layoutOk = vn !== "desktop" || (r.listsFullWidth && r.listsNearProse);
      const darkOk = scheme !== "dark" || ((r.cardBg == null || r.cardBg < 0.1) && (r.nameContrast == null || r.nameContrast >= 4.5) && (r.chipContrast == null || r.chipContrast >= 3));
      const ok = r.cls <= max && r.hScroll <= 1 && !r.rawSup && layoutOk && darkOk;
      report(ok, `${vn} ${scheme} ${path}`, `CLS ${r.cls.toFixed(3)} lists ${r.listsFullWidth}/${r.listsNearProse} card ${r.cardBg} name ${r.nameContrast} chip ${r.chipContrast}`, r);
      await c.close();
    }
  }
}
await b.close();

function lum([r, g, bb]) {
  const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bb);
}
if (failures.length) { console.error("\nFAILURES:\n" + failures.join("\n")); process.exit(1); }
console.log("\nall People/Places/Matters layout checks passed");
