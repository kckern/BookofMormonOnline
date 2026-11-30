#!/usr/bin/env node
// Relationship tiles in the person popup: tooltip + cursor regression check.
//
//   node scripts/relationships-audit/relationships-check.mjs [http://localhost:8201] [--shots=DIR]
//
// Opens /people/nephi1, opens Lehi's popup from the body text (so a popup sits
// over a person page that has its own Relationships list), expands "Show all",
// then moves across every popup tile. For each tile it asserts:
//   - exactly one relationship tooltip is visible and its text equals the
//     tile's person title (data-tip);
//   - the element under the pointer is inside the tile and its computed
//     cursor is `pointer`.
// --shots saves the popup with a tooltip showing (desktop) and the person page's
// tiles (phone, where person links navigate to the page instead of a popup),
// each in light and dark.
// Exits 1 on any failure. ClickUp 86cu8b117.
import { chromium } from "../../frontend/next/node_modules/playwright/index.mjs";

const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:8201").replace(/\/$/, "");
const shots = (args.find((a) => a.startsWith("--shots=")) || "").slice(8);
const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const VIEWPORTS = [
  { name: "desktop", width: 1400, height: 900 },
  { name: "phone", width: 390, height: 844, isMobile: true, hasTouch: true },
];
const SCHEMES = ["light", "dark"];

let failures = 0;
const fail = (msg) => {
  failures++;
  console.log("FAIL", msg);
};

async function openPopup(page) {
  await page.goto(`${base}/people/nephi1`, { waitUntil: "networkidle" });
  await page.waitForSelector(".related_row");
  await page.locator("a.person", { hasText: "Lehi" }).first().click();
  await page.waitForSelector("#popUp .related_row");
  await page.waitForTimeout(800);
}

/** Visible relationship tooltips: [{ id, text }] (react-tooltip injects a <style> child). */
const visibleTips = (page) =>
  page.$$eval(".__react_component_tooltip.show", (tips) =>
    tips
      .filter((t) => t.id.startsWith("relToolTip"))
      .map((t) => ({
        id: t.id,
        text: [...t.childNodes].filter((n) => n.nodeName !== "STYLE").map((n) => n.textContent).join(""),
      })),
  );

async function sweep(page) {
  const more = page.locator("#popUp .related_people button.entity-show-all");
  if (await more.count()) await more.click();
  const rows = page.locator("#popUp .related_row");
  const n = await rows.count();
  if (n < 10) fail(`expected at least 10 popup tiles, got ${n}`);
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    await row.scrollIntoViewIfNeeded();
    const box = await row.boundingBox();
    const pt = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(pt.x, pt.y, { steps: 4 });
    await page.waitForTimeout(150);
    const title = await row.getAttribute("data-tip");
    const tips = await visibleTips(page);
    if (tips.length !== 1) fail(`tile ${i}: ${tips.length} relationship tooltips visible`);
    else if (tips[0].text !== title) fail(`tile ${i}: tooltip "${tips[0].text}" != title "${title}"`);
    const under = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return { inRow: !!el?.closest("#popUp .related_row"), cursor: el && getComputedStyle(el).cursor };
    }, pt);
    if (!under.inRow) fail(`tile ${i}: pointer is not over the tile`);
    if (under.cursor !== "pointer") fail(`tile ${i}: cursor is ${under.cursor}`);
  }
  // After the sweep, every tile still computes to pointer.
  const cursors = await page.$$eval("#popUp .related_row", (rs) => rs.map((r) => getComputedStyle(r).cursor));
  cursors.forEach((c, i) => c !== "pointer" && fail(`tile ${i}: computed cursor ${c} after sweep`));
  return n;
}

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ userAgent: UA, serviceWorkers: "block", viewport: VIEWPORTS[0] });
  const page = await ctx.newPage();
  await openPopup(page);
  const n = await sweep(page);
  console.log(`swept ${n} popup tiles`);
  await ctx.close();

  if (shots) {
    const { mkdirSync } = await import("node:fs");
    mkdirSync(shots, { recursive: true });
    for (const vp of VIEWPORTS) {
      for (const scheme of SCHEMES) {
        const { name, ...viewport } = vp;
        const c = await browser.newContext({
          userAgent: UA,
          serviceWorkers: "block",
          viewport: { width: viewport.width, height: viewport.height },
          isMobile: viewport.isMobile,
          hasTouch: viewport.hasTouch,
          colorScheme: scheme,
        });
        const p = await c.newPage();
        let row;
        if (name === "phone") {
          await p.goto(`${base}/people/nephi1`, { waitUntil: "networkidle" });
          row = p.locator(".related_people .related_row").nth(1);
        } else {
          await openPopup(p);
          row = p.locator("#popUp .related_row").nth(1);
        }
        await row.scrollIntoViewIfNeeded();
        if (name !== "phone") await row.hover();
        await p.waitForTimeout(300);
        await p.screenshot({ path: `${shots}/relationships-${name}-${scheme}.png` });
        await c.close();
      }
    }
    console.log(`screenshots in ${shots}`);
  }
} finally {
  await browser.close();
}

console.log(failures ? `${failures} failure(s)` : "OK");
process.exit(failures ? 1 : 0);
