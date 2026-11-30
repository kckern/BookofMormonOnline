// Page geometry probes (spec 3.2). Pure page.evaluate wrappers.
import type { Page } from "@playwright/test";

/** scrollWidth - innerWidth: > 1px on a phone means something sticks out (spec section 4: gate, no baseline). */
export async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

/** First elements wider than the viewport, for the failure report. */
export async function overflowCulprits(page: Page, limit = 5): Promise<string[]> {
  return page.evaluate((n) => {
    const vw = window.innerWidth;
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > vw + 1) {
        out.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""} right=${Math.round(r.right)}`);
        if (out.length >= n) break;
      }
    }
    return out;
  }, limit);
}
