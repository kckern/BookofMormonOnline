// Init scripts (spec 3.2): everything lands on window.__ux. Runs in the page, before app code.

export function installObservers(): void {
  const w = window as any;
  w.__ux = { cls: 0, clsEntries: [] as { t: number; v: number }[], longtasks: 0, pageerrors: [] as string[] };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as any[]) {
        if (!e.hadRecentInput) { w.__ux.cls += e.value; w.__ux.clsEntries.push({ t: Math.round(e.startTime), v: +e.value.toFixed(4) }); }
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch { /* unsupported entry type */ }
  try {
    new PerformanceObserver((list) => { w.__ux.longtasks += list.getEntries().length; }).observe({ type: "longtask", buffered: true });
  } catch { /* unsupported entry type */ }
}

/** Seed localStorage.preferences.darkMode so the persisted preference agrees with the context colorScheme. */
export function seedTheme(dark: boolean): void {
  try {
    const prev = JSON.parse(localStorage.getItem("preferences") || "{}") || {};
    localStorage.setItem("preferences", JSON.stringify({ ...prev, darkMode: dark }));
  } catch { /* storage blocked */ }
}

/** Deterministic Math.random (mulberry32): the Home sampler picks tiles/refs at random, so without this
 *  the set of GraphQL queries differs run to run and fixtures could never be exhaustive. */
export function seedRandom(seed: number): void {
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Self-test only (UX_FAULT=overflow|pageerror): proves the gates fail loudly. Never set in CI. */
export function injectFault(kind: string): void {
  if (kind === "overflow") {
    document.addEventListener("DOMContentLoaded", () => {
      const d = document.createElement("div");
      d.style.cssText = "width:2400px;height:4px;position:absolute;top:0;left:0";
      document.body.appendChild(d);
    });
  } else if (kind === "pageerror") {
    setTimeout(() => { throw new Error("ux self-test: deliberate uncaught error"); }, 300);
  }
}
