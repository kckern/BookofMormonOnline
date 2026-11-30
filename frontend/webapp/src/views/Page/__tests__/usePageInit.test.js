import { buildInitSteps, buildOpenList, awaitTargetPresent } from "../usePageInit";
vi.mock("src/utils/deepLinkInstrument", () => ({
  recordDeepLinkEvent: vi.fn(),
}));
import { recordDeepLinkEvent } from "src/utils/deepLinkInstrument";

const dom = (html) => { document.body.innerHTML = html; };

const controller = (initOpen, pageSlug = "lehites") => {
  const states = { initOpen, pageSlug, autoClicked: new Set(), openRows: [] };
  return {
    states,
    functions: {
      isRowOpen: (slug) => states.openRows.includes(slug),
      markAutoClicked: (slug) => states.autoClicked.add(slug),
    },
  };
};

afterEach(() => { document.body.innerHTML = ""; });

test("textId: scroll → open parent → open target → final scroll, in DOM order", () => {
  dom(`
    <div class="content"><div class="row">
      <div textid="lehites/3"><span class="reference"><a href="#">3</a></span>
        <div textid="lehites/5"><span class="reference"><a href="#">5</a></span></div>
      </div>
    </div></div>`);
  const { steps } = buildInitSteps(controller({ textId: "5" }));
  expect(steps.map((s) => s.type)).toEqual([
    "scrollToElement",
    "call", "openAndAwait",   // parent lehites/3 (autoClicked tag + open)
    "call", "openAndAwait",   // target lehites/5
    "scrollToElement",        // final corrective scroll
  ]);
});

test("textId with no parent nesting opens only the target", () => {
  dom(`<div class="row"><div textid="lehites/7"><span class="reference"><a>7</a></span></div></div>`);
  const { steps } = buildInitSteps(controller({ textId: "7" }));
  expect(steps.filter((s) => s.type === "openAndAwait")).toHaveLength(1);
});

test("missing textId element reports verseNotFound", () => {
  dom(`<div class="row"></div>`);
  const out = buildInitSteps(controller({ textId: "99" }));
  expect(out.steps).toBeNull();
  expect(out.reason).toBe("verseNotFound");
});

test("goToSection scrolls to the section element", () => {
  dom(`<div id="lehites/some-section" class="pagesection"></div>`);
  const { steps } = buildInitSteps(controller({ goToSection: "some-section" }));
  expect(steps.map((s) => s.type)).toEqual(["scrollToElement"]);
});

test("no target yields empty steps", () => {
  expect(buildInitSteps(controller({})).steps).toEqual([]);
});

test("buildOpenList filters non-string parent slugs", () => {
  dom(`<div class="row"><div textid="lehites/2"><span class="reference"><a>2</a></span></div></div>`);
  const { openSlugs } = buildOpenList("lehites", "2");
  expect(openSlugs).toEqual(["lehites/2"]);
});

test("buildOpenList resolves a bare-leaf alias against full-path textids", () => {
  // URL used the short pageSlug (/zoramites/1) but the rendered row carries the full
  // hierarchical textid. The bare leaf must still resolve (as an alias) and open the
  // real full-path slug, not report verseNotFound.
  dom(`<div class="content"><div class="row"><div textid="reign-of-judges/zoramites/1"><span class="reference"><a>1</a></span></div></div></div>`);
  const { targetRow, openSlugs } = buildOpenList("zoramites", "1");
  expect(targetRow).not.toBeNull();
  expect(openSlugs).toEqual(["reign-of-judges/zoramites/1"]);
});

test("buildOpenList leaf fallback does not mis-match a longer number (/11 for /1)", () => {
  dom(`<div class="content"><div class="row"><div textid="reign-of-judges/zoramites/11"><span class="reference"><a>11</a></span></div></div></div>`);
  const { targetRow } = buildOpenList("zoramites", "1");
  expect(targetRow).toBeNull();
});

test("openAndAwait isOpen reads openRows membership — state is the truth, not the DOM class", () => {
  dom(`<div class="row"><div textid="lehites/7"><span class="reference"><a>7</a></span></div></div>`);
  const c = controller({ textId: "7" });
  const { steps } = buildInitSteps(c);
  const open = steps.find((s) => s.type === "openAndAwait");
  expect(open.isOpen()).toBe(false);
  c.states.openRows.push("lehites/7");
  expect(open.isOpen()).toBe(true);
});

test("a preOpened row (rendered open for the deeplink) still gets its activating click", () => {
  dom(`<div class="row"><div textid="lehites/7"><span class="reference"><a>7</a></span></div></div>`);
  const c = controller({ textId: "7" });
  c.states.preOpened = ["lehites/7"];
  c.functions.isPreOpened = (slug) => c.states.preOpened.includes(slug);
  c.states.openRows.push("lehites/7");
  const open = buildInitSteps(c).steps.find((s) => s.type === "openAndAwait");
  expect(open.isOpen()).toBe(false); // open on screen, not activated: click it
  c.states.preOpened = []; // the click activated it (setActiveRow)
  expect(open.isOpen()).toBe(true);
});

// ── awaitTargetPresent tests ──────────────────────────────────────────────────

let rafQueue;
const flushFrames = async (n) => {
  for (let i = 0; i < n; i++) {
    const q = [...rafQueue];
    rafQueue = [];
    q.forEach((cb) => cb());
    await Promise.resolve();
  }
};

beforeEach(() => {
  vi.useFakeTimers();
  rafQueue = [];
  window.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };
  window.cancelAnimationFrame = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

test("awaitTargetPresent resolves true immediately when selector already in DOM", async () => {
  dom(`<div id="lehites/3"></div>`);
  const result = await awaitTargetPresent(`[id="lehites/3"]`);
  expect(result).toBe(true);
  // No rAF scheduled when the element is already present
  expect(rafQueue).toHaveLength(0);
});

test("awaitTargetPresent resolves false after timeout when element never appears", async () => {
  // Nothing in DOM for this selector
  const p = awaitTargetPresent(`[textid="lehites/missing"]`, { timeoutMs: 1000 });
  // Advance fake timers past the timeout
  vi.advanceTimersByTime(1001);
  // Drain any pending microtasks/rAF frames
  await flushFrames(2);
  await expect(p).resolves.toBe(false);
});

test("buildInitSteps: call step (itemOpened) comes before its paired openAndAwait for nested textId", () => {
  dom(`
    <div class="content"><div class="row">
      <div textid="lehites/3"><span class="reference"><a href="#">3</a></span>
        <div textid="lehites/5"><span class="reference"><a href="#">5</a></span></div>
      </div>
    </div></div>`);
  const autoClicked = new Set();
  const { steps } = buildInitSteps({
    states: { initOpen: { textId: "5" }, pageSlug: "lehites", autoClicked, openRows: [] },
    functions: {
      isRowOpen: () => false,
      markAutoClicked: (slug) => autoClicked.add(slug),
    },
  });
  // Find the first call+openAndAwait pair for the parent slug
  const types = steps.map((s) => s.type);
  // call must immediately precede openAndAwait
  const callIdx = types.indexOf("call");
  expect(callIdx).toBeGreaterThan(-1);
  expect(types[callIdx + 1]).toBe("openAndAwait");
  // Invoke the call step fn; it should emit itemOpened for the parent slug
  steps[callIdx].fn();
  expect(recordDeepLinkEvent).toHaveBeenCalledWith("initPageItem:itemOpened", { slug: "lehites/3" });
  // autoClicked must also have been populated
  expect(autoClicked.has("lehites/3")).toBe(true);
});
