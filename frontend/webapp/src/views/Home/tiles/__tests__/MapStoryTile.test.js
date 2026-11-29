import React from "react";
import fs from "node:fs";
import path from "node:path";
import { act, cleanup as cleanupAll, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { displayPersonName } from "../textUtils";
import { legsOf } from "../mapStoryPath";
import MapStoryTile, {
  homeStoryTitle,
  playbackTiming,
} from "../MapStoryTile";

// OpenLayers requires a real canvas. This contract stub exposes all important
// state and callbacks owned by the tile without replacing their semantics.
vi.mock("../MapStoryTileInner", () => ({
  __esModule: true,
  default: ({ moves, step, complete, animate, playing, onSelectStep, onMapInteraction, onRecenter }) => {
    if (globalThis.__throwMapStoryInner) throw new Error("ol exploded");
    return (
    <div
      data-testid="map-canvas"
      data-step={step}
      data-complete={String(complete)}
      data-animate={String(animate)}
      data-playing={String(playing)}
      data-stop-names={moves.map((move) => `${move.startName}|${move.endName}`).join(",")}
    >
      <button type="button" data-testid="map-cluster" onClick={() => onSelectStep(1)}>cluster</button>
      <button type="button" data-testid="map-manipulate" onClick={onMapInteraction}>manipulate</button>
      <button type="button" data-testid="map-recenter" onClick={onRecenter}>recenter</button>
    </div>
    );
  },
}));
vi.mock("src/views/_Common/ScripturePopup", () => ({
  __esModule: true,
  default: () => null,
  openScripture: vi.fn(),
}));
import { openScripture } from "src/views/_Common/ScripturePopup";

const data = {
  slug: "lehis-journey",
  title: "Lehi's Journey",
  description: "From Jerusalem to the promised land",
  moves: [
    {
      seq: 1,
      start: "jerusalem",
      end: "valley-of-lemuel",
      startName: "Jerusalem",
      endName: "Valley of Lemuel",
      people: [{ slug: "lehi", name: "Lehi" }, { slug: "nephi1", name: "Nephi" }],
      description: "Fled into the wilderness",
      duration: "3 days",
      ref: "1 Nephi 2:4",
      startLat: "18.1",
      startLng: "-87.2",
      endLat: "18.3",
      endLng: "-87.0",
    },
    {
      seq: 2,
      start: "valley-of-lemuel",
      end: "bountiful",
      startName: "Valley of Lemuel",
      endName: "Bountiful",
      people: [{ slug: "lehi", name: "Lehi" }],
      description: "Eight years in the wilderness",
      duration: "8 years",
      ref: "1 Nephi 17:4",
      startLat: "18.3",
      startLng: "-87.0",
      endLat: "18.6",
      endLng: "-86.7",
    },
  ],
};

let reduceMotion = false;

const renderTile = (story = data) =>
  render(
    <MemoryRouter>
      <MapStoryTile data={story} />
    </MemoryRouter>,
  );

const mapCanvas = () => screen.getByTestId("map-canvas");
const mapState = (name) => mapCanvas().getAttribute(`data-${name}`);

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn(() => ({
      matches: reduceMotion,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  });
});

beforeEach(() => {
  reduceMotion = false;
  window.matchMedia.mockImplementation(() => ({
    matches: reduceMotion,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
  vi.useFakeTimers();
  openScripture.mockClear();
  // The component now routes its strings through label(); seed the dictionary so
  // label() resolves to real English (it returns " " when the dictionary is unset).
  global.dictionary = {
    mapstory_play: "Play journey",
    mapstory_pause: "Pause journey",
    mapstory_summary: "Story summary",
    mapstory_move: "Move $1",
    mapstory_detached: "story resumes elsewhere",
    mapstory_detached_title: "This movement begins a new geographic run",
    mapstory_meta: "$1 moves · $2 places",
    map: "Map",
    view_more: "View more",
  };
});

afterEach(() => {
  globalThis.__throwMapStoryInner = false;
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  delete global.dictionary;
});

describe("MapStoryTile", () => {
  test("communicates the whole journey before the user waits for playback", () => {
    renderTile();
    expect(screen.getByText("Lehi's Journey")).toBeTruthy();
    expect(screen.getByText("2 moves · 3 places")).toBeTruthy();
    expect(screen.getByText("Move 1 of 2")).toBeTruthy();
    expect(screen.getAllByText(/Jerusalem/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Bountiful/).length).toBeGreaterThan(0);
  });

  // Overhaul 2026-11-28: the tile opens as a still — scene 1 highlighted on the
  // whole-journey map, the story's premise and route in the header — and never
  // starts moving on its own. Play is the reader's choice.
  test("opens paused on scene 1 with the premise and route above the map", () => {
    const { container } = renderTile();
    expect(mapState("playing")).toBe("false");
    expect(mapState("complete")).toBe("false");
    expect(mapState("step")).toBe("0");
    expect(screen.getByLabelText("Play journey")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(60000); });
    expect(mapState("step")).toBe("0");
    const header = container.querySelector(".mapStoryHeader");
    expect(within(header).getByText("From Jerusalem to the promised land")).toBeTruthy();
    expect(within(header).getByText("Jerusalem → Bountiful")).toBeTruthy();
    // the premise is said once (header), not again on the complete card; the
    // footer no longer repeats the route under the beat card
    expect(container.querySelector(".mapStoryFooterRoute")).toBeNull();
    expect(container.querySelector(".mapStoryBeatSizer .mapStoryComplete .mapStoryDesc")).toBeNull();
  });

  test("a story without a description has no empty dek", () => {
    const { container } = renderTile({ ...data, description: "" });
    expect(container.querySelector(".mapStoryDek")).toBeNull();
  });

  test("paces each move for readability and gives content-rich beats more dwell", () => {
    const rich = playbackTiming({ description: "Eight years in the wilderness", ref: "1 Nephi 17:4" });
    const plain = playbackTiming({});
    expect(rich.travelMs).toBe(plain.travelMs);
    expect(rich.stepMs).toBeGreaterThan(plain.stepMs);
    expect(plain.stepMs).toBeGreaterThanOrEqual(3000);
    expect(plain.stepMs).toBe(plain.travelMs + 2000);
  });

  test("deep-links both title and CTA to the sampled story", () => {
    renderTile();
    expect(screen.getByRole("link", { name: "Lehi's Journey" }).getAttribute("href"))
      .toBe("/map/internal/story/lehis-journey");
    expect(screen.getByRole("link", { name: "Explore" }).getAttribute("href"))
      .toBe("/map/internal/story/lehis-journey");
  });

  test("uses display names and does not leak place slugs", () => {
    renderTile();
    expect(screen.getAllByText(/Valley of Lemuel/).length).toBeGreaterThan(0);
    expect(screen.queryByText("valley-of-lemuel")).toBeNull();
  });

  // Blind story audit D4: the "<Name>'s Recolonization" rewrite misnamed the
  // Noah story (Alma's flight from King Noah) and no longer matched the story
  // page's own title. Home shows the story's title as the destination does.
  test("shows the story title exactly as its destination page does", () => {
    expect(homeStoryTitle("Recolonization Noah")).toBe("Recolonization Noah");
    renderTile({ ...data, title: "Recolonization Noah" });
    expect(screen.getByText("Recolonization Noah")).toBeTruthy();
    expect(screen.queryByText(/Noah’s Recolonization/)).toBeNull();
  });

  test("opens the active move's scripture reference", () => {
    renderTile();
    fireEvent.click(screen.getByRole("button", { name: "1 Nephi 2:4" }));
    expect(openScripture.mock.calls.map((c) => c[0])).toContain("1 Nephi 2:4");
  });

  test("returns null with fewer than two coordinate-complete moves", () => {
    const { container } = renderTile({ ...data, moves: data.moves.slice(0, 1) });
    expect(container.firstChild).toBeNull();
  });

  test("drops invalid geometry instead of taking down the map", () => {
    const invalid = { ...data, moves: [data.moves[0], { ...data.moves[1], endLat: "not-a-number" }] };
    const { container } = renderTile(invalid);
    expect(container.firstChild).toBeNull();
  });

  test("Play advances through each move and holds on completion instead of looping", () => {
    renderTile();
    fireEvent.click(screen.getByLabelText("Play journey"));
    const stepOne = playbackTiming(data.moves[0]).stepMs;
    const stepTwo = playbackTiming(data.moves[1]).stepMs;

    act(() => { vi.advanceTimersByTime(stepOne); });
    expect(mapState("step")).toBe("1");
    act(() => { vi.advanceTimersByTime(stepTwo); });
    expect(mapState("complete")).toBe("true");
    expect(screen.getAllByText("Journey complete").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Replay journey")).toBeTruthy();
    expect(screen.getByLabelText("Journey move").value).toBe(String(data.moves.length));

    act(() => { vi.advanceTimersByTime(stepOne + stepTwo + 10000); });
    expect(mapState("complete")).toBe("true");
    expect(mapState("step")).toBe("1");
  });

  test("play starts progression and pause freezes it where it is", () => {
    renderTile();
    fireEvent.click(screen.getByLabelText("Play journey"));
    expect(mapState("playing")).toBe("true");
    fireEvent.click(screen.getByLabelText("Pause journey"));
    act(() => { vi.advanceTimersByTime(60000); });
    expect(mapState("step")).toBe("0");
    expect(mapState("playing")).toBe("false");
    fireEvent.click(screen.getByLabelText("Play journey"));
    expect(mapState("playing")).toBe("true");
  });

  test("keyboard entry pauses automatic updates", () => {
    renderTile();
    fireEvent.click(screen.getByLabelText("Play journey"));
    fireEvent.keyDown(screen.getByTestId("map-story-tile"), { key: "Tab" });
    expect(screen.getByLabelText("Play journey")).toBeTruthy();
    expect(mapState("playing")).toBe("false");
  });

  test("previous, next, and the labeled scrubber select moves and pause", () => {
    renderTile();
    fireEvent.click(screen.getByLabelText("Next move"));
    expect(mapState("step")).toBe("1");
    expect(screen.getByText("Move 2 of 2")).toBeTruthy();
    expect(screen.getByLabelText("Play journey")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Previous move"));
    expect(mapState("step")).toBe("0");
    fireEvent.change(screen.getByLabelText("Journey move"), { target: { value: "2" } });
    expect(mapState("step")).toBe("1");
    expect(screen.getByLabelText("Journey move").getAttribute("aria-valuetext"))
      .toContain("Valley of Lemuel to Bountiful");
  });

  test("next from the last move enters the useful completed state", () => {
    renderTile();
    fireEvent.click(screen.getByLabelText("Next move"));
    fireEvent.click(screen.getByLabelText("Next move"));
    expect(mapState("complete")).toBe("true");
    expect(screen.getByLabelText("Next move").disabled).toBe(true);
  });

  test("replay returns to the first movement", () => {
    renderTile();
    fireEvent.click(screen.getByLabelText("Next move"));
    fireEvent.click(screen.getByLabelText("Next move"));
    fireEvent.click(screen.getByLabelText("Replay journey"));
    expect(mapState("complete")).toBe("false");
    expect(mapState("step")).toBe("0");
    expect(mapState("playing")).toBe("true");
  });

  test("map clusters can progressively jump to a future move", () => {
    renderTile();
    fireEvent.click(screen.getByTestId("map-cluster"));
    expect(mapState("step")).toBe("1");
    expect(mapState("playing")).toBe("false");
  });

  test("map manipulation pauses playback and exposes recovery context", () => {
    renderTile();
    fireEvent.click(screen.getByTestId("map-manipulate"));
    expect(screen.getByText("Playback paused while you explore the map.")).toBeTruthy();
    expect(mapState("playing")).toBe("false");
    fireEvent.click(screen.getByTestId("map-recenter"));
    expect(screen.queryByText("Playback paused while you explore the map.")).toBeNull();
  });

  test("the live card shows only the selected beat", () => {
    const { container } = renderTile();
    const live = () => within(container.querySelector(".mapStoryBeatLive"));
    expect(live().getByText("Fled into the wilderness")).toBeTruthy();
    expect(live().queryByText("Eight years in the wilderness")).toBeNull();
    fireEvent.click(screen.getByLabelText("Next move"));
    expect(live().queryByText("Fled into the wilderness")).toBeNull();
    expect(live().getByText("Eight years in the wilderness")).toBeTruthy();
  });

  test("keeps traveler identity in the text equivalent and active caption", () => {
    renderTile();
    expect(screen.getAllByText(/Lehi, Nephi/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Traveling:/).length).toBeGreaterThan(0);
  });

  test("explains discontinuities without drawing a fabricated connection", () => {
    const broken = {
      ...data,
      moves: [data.moves[0], { ...data.moves[1], start: "somewhere-else", startName: "Somewhere Else" }],
    };
    const { container } = renderTile(broken);
    fireEvent.click(screen.getByLabelText("Next move"));
    // Phase 2: the break is drawn (dashed leg, legsOf().detached), not narrated —
    // "story resumes elsewhere" puzzled first-time readers.
    expect(legsOf(broken.moves)[1].detached).toBe(true);
    expect(within(container.querySelector(".mapStoryBeatLive")).queryByText("story resumes elsewhere")).toBeNull();
    expect(container.querySelector(".mapStoryDetached")).toBeNull();
  });

  test("reduced motion opens on the same still as everyone, without easing or churn", () => {
    reduceMotion = true;
    renderTile();
    expect(mapState("animate")).toBe("false");
    expect(mapState("playing")).toBe("false");
    expect(mapState("complete")).toBe("false");
    expect(screen.getByLabelText("Journey move").value).toBe("1");
    act(() => { vi.advanceTimersByTime(60000); });
    expect(mapState("step")).toBe("0");
  });

  test("shows start and end place thumbnails in the active move card", () => {
    const { container } = renderTile();
    expect(container.querySelector('img[src$="/places/jerusalem"]')).toBeTruthy();
    expect(container.querySelector('img[src$="/places/valley-of-lemuel"]')).toBeTruthy();
  });
});

test("MapStoryTileInner never shadows the global Map", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "../MapStoryTileInner.js"), "utf8");
  expect(src).not.toMatch(/import\s+Map\s+from\s+["']ol\/Map["']/);
  expect(src).toMatch(/import\s+OlMap\s+from\s+["']ol\/Map["']/);
});

describe("MapStoryTile — Task 10h regressions", () => {
  test("empty and minimal payloads collapse or render without undefined/NaN/broken images", () => {
    const { container: c1 } = renderTile(null);
    expect(c1.firstChild).toBeNull();
    cleanupAll();
    const { container: c2 } = renderTile({ slug: "x", moves: [] });
    expect(c2.firstChild).toBeNull();
    cleanupAll();
    const bare = (s, e, a, b) => ({ start: s, end: e, startLat: a, startLng: a, endLat: b, endLng: b });
    const { container } = renderTile({ slug: "bare", title: "", moves: [bare("a", "b", 1, 2), bare("b", "c", 2, 3)] });
    expect(container.textContent).not.toMatch(/undefined|NaN|null/);
    container.querySelectorAll("img").forEach((img) => expect(img.getAttribute("src")).not.toMatch(/undefined|null/));
  });

  test("no raw i18n keys leak when the labels table lacks the mapstory_* rows", () => {
    global.dictionary = { map: "Map" }; // label() echoes unknown keys
    const { container } = renderTile();
    const attrs = [...container.querySelectorAll("*")].flatMap((el) =>
      ["aria-label", "title", "aria-valuetext"].map((a) => el.getAttribute(a) || ""));
    expect(container.textContent + attrs.join(" ")).not.toMatch(/mapstory_|view_more|\bexplore\b/);
    expect(screen.getByLabelText("Play journey")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(60000); });
    expect(container.textContent).not.toMatch(/mapstory_/);
    expect(container.textContent).toMatch(/2 moves · 3 places/);
  });

  test("the Layer-2 CTA uses the TileCTA explore verb", () => {
    const { container } = renderTile();
    const cta = container.querySelector(".mapStoryFooter .tileCTA");
    expect(cta.textContent.trim()).toBe("Explore");
    expect(cta.getAttribute("href")).toBe("/map/internal/story/lehis-journey");
  });

  test("disambiguation digits render as superscripts, never 'Alma2'", () => {
    const story = { ...data, moves: data.moves.map((m) => ({ ...m, people: [{ slug: "alma2", name: "Alma2" }] })) };
    const { container } = renderTile(story);
    expect(container.textContent).not.toMatch(/Alma2/);
    expect(container.textContent).toMatch(/Alma²/);
  });

  test("titles are not rewritten (only disambiguation digits are styled)", () => {
    expect(homeStoryTitle("Recolonization Limhi")).toBe("Recolonization Limhi");
    expect(homeStoryTitle("Alma2 Flees")).toBe("Alma² Flees");
  });

  test("a round trip reads 'Round trip from X', not 'X → X'", () => {
    const story = { ...data, moves: [data.moves[0], { ...data.moves[1], end: "jerusalem", endName: "Jerusalem" }] };
    const { container } = renderTile(story);
    expect(container.textContent).not.toMatch(/Jerusalem\s*→\s*Jerusalem/);
    expect(container.textContent).toMatch(/Round trip from Jerusalem/);
  });

  test("when the map boundary trips, autoplay stops and the transport hides", () => {
    globalThis.__throwMapStoryInner = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = renderTile();
    spy.mockRestore();
    expect(container.querySelector(".mapStoryFallback")).toBeTruthy();
    expect(container.querySelector(".mapStoryControls")).toBeNull();
    expect(container.querySelector(".mapStoryPlaybackStatus")).toBeNull();
    const before = container.textContent;
    act(() => { vi.advanceTimersByTime(60000); });
    expect(container.textContent).toBe(before);
  });

  test("playback stops while the tab is hidden and resumes when it is visible again", () => {
    renderTile();
    fireEvent.click(screen.getByLabelText("Play journey"));
    expect(mapState("playing")).toBe("true");
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(mapState("playing")).toBe("false");
    act(() => { vi.advanceTimersByTime(60000); });
    expect(mapState("step")).toBe("0");
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(mapState("playing")).toBe("true");
  });

  test("playback stops while the tile is offscreen", () => {
    let cb;
    const prev = global.IntersectionObserver;
    global.IntersectionObserver = class { constructor(fn) { cb = fn; } observe() {} disconnect() {} };
    try {
      renderTile();
      act(() => cb([{ isIntersecting: true, intersectionRatio: 1 }]));
      fireEvent.click(screen.getByLabelText("Play journey"));
      expect(mapState("playing")).toBe("true");
      act(() => cb([{ isIntersecting: false, intersectionRatio: 0 }]));
      expect(mapState("playing")).toBe("false");
      act(() => { vi.advanceTimersByTime(60000); });
      expect(mapState("step")).toBe("0");
    } finally {
      global.IntersectionObserver = prev;
    }
  });

  test("thumbnails and the place images go through TileImage (srcset-capable)", () => {
    const { container } = renderTile();
    const thumbs = container.querySelectorAll("img.mapStoryPlaceThumb");
    expect(thumbs.length).toBe(2);
    thumbs.forEach((img) => expect(img.classList.contains("tileImage")).toBe(true));
  });
});

describe("MapStory source/CSS guards", () => {
  const inner = fs.readFileSync(path.resolve(__dirname, "../MapStoryTileInner.js"), "utf8");
  const css = fs.readFileSync(path.resolve(__dirname, "../../Sampler.css"), "utf8");
  test("cluster keys cannot collide (no bare key={cluster.id})", () => {
    expect(inner).not.toMatch(/key=\{cluster\.id\}/);
  });
  test("overlay registries are lazily initialized (no Map construction per render)", () => {
    expect(inner).not.toMatch(/useRef\(\s*new Map\(\)/);
    expect(inner).not.toMatch(/useRef\(\{\s*markers:\s*new Map/);
  });
  test("no off-palette blue/oxblood/green chrome in the MapStory CSS", () => {
    const block = css.split("\n").filter((l) => /mapStory|mapTileFrame/.test(l) || true).join("\n");
    const start = block.indexOf("---- map-story tile");
    const end = block.indexOf("Multi-edition cropped-verse");
    const story = block.slice(start, end);
    expect(story.length).toBeGreaterThan(100);
    expect(story).not.toMatch(/#45679e|69,\s*103,\s*158|#96362f|#2f6749|#397054|#8b2f29|#8b302a|#7f2d28|#2e5943|#9f3932|#c85a51|#b95850/i);
  });
});

describe("MapStoryTile — story audit fixes (2026-10-16)", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "../../Sampler.css"), "utf8");
  const rule = (sel) => {
    const i = css.indexOf(`${sel} {`);
    return i < 0 ? "" : css.slice(i, css.indexOf("}", i));
  };

  test("C4/H3: the move description is an in-place Read more, not a dead CSS clamp", () => {
    const long = Array.from({ length: 80 }, (_, i) => `w${i}`).join(" ");
    const { container } = renderTile({ ...data, moves: data.moves.map((m) => ({ ...m, description: long })) });
    const desc = container.querySelector(".mapStoryDesc");
    expect(desc.querySelector(".clampLines")).toBeTruthy();
    expect(rule(".mapStoryTile .mapStoryDesc")).not.toMatch(/line-clamp/);
  });

  test("clicking inside the beat card (Read more, ref) pauses playback", () => {
    const { container } = renderTile();
    fireEvent.click(screen.getByLabelText("Play journey"));
    act(() => { vi.advanceTimersByTime(10); });
    fireEvent.click(container.querySelector(".mapStoryStage"));
    expect(mapState("playing")).toBe("false");
  });

  // Blind story audit A1: inside the frame the hint covered the bottom strip of
  // the map (active marker, its label, the party). Phase 2 (2026-11-28): the
  // status row is gone; the hint takes the move counter's place in the single
  // fixed-height control row, so it is still never over the map and the tile
  // still never grows (B2).
  test("A1/B2: the paused hint sits in the fixed-height control row, not over the map", () => {
    const { container } = renderTile();
    fireEvent.click(screen.getByTestId("map-manipulate"));
    const hint = screen.getByText("Playback paused while you explore the map.");
    expect(container.querySelector(".mapTileFrame").contains(hint)).toBe(false);
    expect(container.querySelector(".mapStoryControls").contains(hint)).toBe(true);
    expect(container.querySelector(".mapStoryPlaybackStatus")).toBeNull();
    expect(rule(".mapStoryControls")).toMatch(/height:\s*44px/);
    fireEvent.click(screen.getByTestId("map-recenter"));
    expect(screen.queryByText("Playback paused while you explore the map.")).toBeNull();
    expect(screen.getByText("Move 1 of 2")).toBeTruthy();
  });

  test("A1: the title wraps to two lines instead of a one-line ellipsis", () => {
    const t = rule(".mapStoryTitle");
    expect(t).not.toMatch(/white-space:\s*nowrap/);
    expect(t).toMatch(/line-clamp:\s*2/);
  });

  test("C5: the scrubber gets the gold house focus ring", () => {
    expect(rule(".mapStoryScrubber:focus-visible")).toMatch(/outline:\s*2px solid #c9a24b/);
  });

  test("F2: coarse pointers get a 44px scrubber", () => {
    expect(css).toMatch(/@media \(pointer: coarse\)\s*\{[^}]*\.mapStoryScrubber\s*\{\s*height:\s*44px/);
  });

  test("A4: gold stays on the primary action; scrubber fill and the complete mark are neutral", () => {
    expect(rule(".mapStoryScrubber::-webkit-slider-runnable-track")).not.toMatch(/#c9a24b/);
    expect(rule(".mapStoryScrubber::-webkit-slider-thumb")).not.toMatch(/#c9a24b/);
    expect(rule(".mapStoryCompleteMark")).not.toMatch(/#c9a24b/);
  });
});

describe("MapStoryTile — overhaul Phase 2 (2026-11-28)", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "../../Sampler.css"), "utf8");
  const rule = (sel) => {
    const i = css.indexOf(`${sel} {`);
    return i < 0 ? "" : css.slice(i, css.indexOf("}", i));
  };
  const rem = (sel) => Number((rule(sel).match(/font-size:\s*([\d.]+)rem/) || [])[1]);

  test("one 44px control row: play, prev, the move counter over a labeled slider, next; no legend", () => {
    const { container } = renderTile();
    const rows = container.querySelectorAll(".mapStoryControls");
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.querySelectorAll("button")).toHaveLength(3);
    expect(row.querySelectorAll('input[type="range"]')).toHaveLength(1);
    expect(row.querySelector(".mapStoryMoveState").textContent).toBe("Move 1 of 2");
    expect(screen.getByLabelText("Journey move")).toBeTruthy();
    expect(container.querySelector(".mapStoryPlaybackStatus")).toBeNull();
    expect(container.querySelector(".mapStoryLegend")).toBeNull();
    expect(css.slice(css.indexOf("---- map-story tile"))).not.toMatch(/\.mapStoryLegend|\.mapStoryPlaybackStatus/);
    expect(rule(".mapStoryControls")).toMatch(/height:\s*44px/);
    expect(rule(".mapStoryControlButton")).toMatch(/width:\s*44px/);
    expect(rule(".mapStoryControlButton")).toMatch(/height:\s*44px/);
  });

  test("sentence first: the narrative is the card's primary text, the leg a meta line beside the ref", () => {
    const { container } = renderTile();
    const body = container.querySelector(".mapStoryBeatLive .mapStoryBeatBody");
    const order = [...body.children].map((el) => el.className.split(" ")[0]);
    expect(order.indexOf("mapStoryDesc")).toBeLessThan(order.indexOf("mapStoryBeatMeta"));
    expect(body.querySelector(".mapStoryBeatMeta .mapStoryLeg")).toBeTruthy();
    expect(body.querySelector(".mapStoryBeatMeta .mapStoryRef")).toBeTruthy();
    expect(body.querySelectorAll("img.mapStoryPlaceThumb")).toHaveLength(2);
    expect(rem(".mapStoryTile .mapStoryDesc")).toBeGreaterThan(rem(".mapStoryLeg"));
    expect(rule(".mapStoryTile .mapStoryDesc")).not.toMatch(/color:\s*#555/);
  });

  test("a multi-word person keeps the digit out of the name (title only); single names keep the superscript", () => {
    const story = {
      ...data,
      moves: data.moves.map((m) => ({
        ...m,
        people: [{ slug: "lamanite-king1", name: "Lamanite King1" }, { slug: "alma2", name: "Alma2" }],
      })),
    };
    const { container } = renderTile(story);
    expect(container.textContent).not.toMatch(/Lamanite King[¹1]/);
    expect(container.textContent).toMatch(/Lamanite King/);
    expect(container.textContent).toMatch(/Alma²/);
    const king = [...container.querySelectorAll("[title]")].find((el) => /Lamanite King/.test(el.getAttribute("title")));
    expect(king.getAttribute("title")).toBe("Lamanite King 1");
    const attrs = [...container.querySelectorAll("*")].map((el) => el.getAttribute("aria-label") || "").join(" ");
    expect(attrs).not.toMatch(/Lamanite King[¹1]/);
  });

  test("the move card clamps at four lines so a Read more pill is the exception, not the reserve", () => {
    const { container } = renderTile();
    expect(container.querySelector(".mapStoryBeatLive .mapStoryDesc .clampLines").style.getPropertyValue("--clamp-lines")).toBe("4");
  });

  test("the party is hidden on the opening still and shown from the first Play or scrub", () => {
    const inner = fs.readFileSync(path.resolve(__dirname, "../MapStoryTileInner.js"), "utf8");
    expect(inner).toMatch(/showsParty\(/);
    expect(rule(".mapStoryTravelerParty.isIntro")).toMatch(/visibility:\s*hidden/);
  });
});

// Story audit A2: labels collided on screen although the collision solver
// placed them apart. syncOverlay writes left/top straight to the DOM every
// frame; after the settle-time layout, React skipped rewriting a style whose
// prop value had not changed since ITS last render, so the DOM kept a stale,
// mid-animation position. The settled overlay must be pushed to the DOM.
test("MapStoryTileInner re-syncs the DOM overlay whenever a new layout lands", () => {
  const inner = fs.readFileSync(path.resolve(__dirname, "../MapStoryTileInner.js"), "utf8");
  expect(inner).toMatch(/useLayoutEffect\(\(\) => \{\s*syncOverlayRef\.current\?\.\(\);?\s*\}, \[overlay\]\)/);
});

describe("MapStoryTile — blind story audit (2026-10-16)", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "../../Sampler.css"), "utf8");
  const rule = (sel) => {
    const i = css.indexOf(`${sel} {`);
    return i < 0 ? "" : css.slice(i, css.indexOf("}", i));
  };

  // B2 (P1): the beat card's fixed min-height was smaller than a beat with a
  // 3-line description + Read more, so autoplay resized the tile and shifted
  // the masonry column on every move. Every beat (and the complete card) now
  // sits in one grid cell as an invisible sizer, so the stage is always as
  // tall as the tallest beat and never changes height while playing.
  test("B2: the stage stacks an invisible sizer for every beat and the complete card", () => {
    const { container } = renderTile();
    const stage = container.querySelector(".mapStoryStage");
    const sizers = stage.querySelectorAll(".mapStoryBeatSizer");
    expect(sizers).toHaveLength(data.moves.length + 1);
    sizers.forEach((sizer) => {
      expect(sizer.getAttribute("aria-hidden")).toBe("true");
      expect(sizer.hasAttribute("inert")).toBe(true);
      // sizers never fetch images or offer controls
      expect(sizer.querySelector("img")).toBeNull();
    });
    expect(stage.querySelector(".mapStoryBeatSizer .mapStoryComplete")).toBeTruthy();
    expect(stage.querySelectorAll(".mapStoryBeatLive")).toHaveLength(1);
    expect(rule(".mapStoryStage")).toMatch(/display:\s*grid/);
    expect(rule(".mapStoryStage > *")).toMatch(/grid-area:\s*1\s*\/\s*1/);
    expect(rule(".mapStoryBeatSizer")).toMatch(/visibility:\s*hidden/);
  });

  test("B2: stepping never changes which sizers exist", () => {
    const { container } = renderTile();
    const before = container.querySelector(".mapStoryStage").querySelectorAll(".mapStoryBeatSizer").length;
    fireEvent.click(screen.getByLabelText("Next move"));
    fireEvent.click(screen.getByLabelText("Next move"));
    expect(container.querySelector(".mapStoryStage").querySelectorAll(".mapStoryBeatSizer").length).toBe(before);
  });

  // C1: under reduced motion Play/Replay looked live but did nothing.
  test("C1: reduced motion — Play steps through the moves with hard cuts", () => {
    reduceMotion = true;
    renderTile();
    expect(mapState("complete")).toBe("false");
    fireEvent.click(screen.getByLabelText("Play journey"));
    expect(mapState("step")).toBe("0");
    expect(mapState("animate")).toBe("false");
    expect(mapState("playing")).toBe("true");
    expect(screen.getByLabelText("Pause journey")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(playbackTiming(data.moves[0]).stepMs + 10); });
    expect(mapState("step")).toBe("1");
  });

  test("C1: reduced motion never plays on its own", () => {
    reduceMotion = true;
    renderTile();
    act(() => { vi.advanceTimersByTime(60000); });
    expect(mapState("playing")).toBe("false");
    expect(mapState("step")).toBe("0");
  });

  test("C1: the Inner camera respects reduced motion (frames without easing)", () => {
    const inner = fs.readFileSync(path.resolve(__dirname, "../MapStoryTileInner.js"), "utf8");
    expect(inner).not.toMatch(/frameStepRef\.current\(true\)/);
  });

  // F1: the fitted camera ran past the FARMS artwork, leaving blank gutters.
  test("F1: the view is bounded by the artwork and overflow reads as its sea", () => {
    const inner = fs.readFileSync(path.resolve(__dirname, "../MapStoryTileInner.js"), "utf8");
    expect(inner).toMatch(/extent:\s*ARTWORK_EXTENT/);
    expect(inner).toMatch(/showFullExtent:\s*true/);
    expect(rule(".mapStoryTile .mapTileFrame")).toMatch(/background:\s*#85cbf7/i);
  });

  // F2: touch targets.
  test("F2: coarse pointers get 44px hits on the eyebrow, the ref chip and map labels", () => {
    const coarse = [...css.matchAll(/@media \(pointer: coarse\)\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
    expect(coarse).toMatch(/\.mapStoryTile \.tileHeading a::after/);
    expect(coarse).toMatch(/\.mapStoryPlaceLabel::after/);
    expect(rule(".mapStoryTile .mapStoryRef")).toMatch(/z-index:\s*1/);
  });

  // R6 A1: the stage reserve is the tallest beat's own content, not a fixed
  // 10.5rem floor; the traveller line follows the description, and the leg
  // row keeps the arrow beside the names at any width.
  test("R6 A1: no fixed beat floor, traveller under the prose, leg row hugs its names", () => {
    expect(rule(".mapStoryBeat")).not.toMatch(/min-height/);
    expect(rule(".mapStoryTravelerText")).not.toMatch(/margin:\s*auto/);
    expect(rule(".mapStoryLeg")).toMatch(/max-content/);
    expect(rule(".mapStoryLeg")).toMatch(/justify-content:\s*start/);
  });

  // A5: one inner radius, no extra frame chrome.
  test("A5: frame and beat card share one radius and the frame drops its inset highlight", () => {
    const radius = (sel) => (rule(sel).match(/border-radius:\s*([\d.]+rem)/) || [])[1];
    expect(radius(".mapStoryTile .mapTileFrame")).toBe(radius(".mapStoryBeat"));
    expect(rule(".mapStoryTile .mapTileFrame")).not.toMatch(/inset 0 0 0 1px/);
  });

  // A1: labels draw above the traveler party, never under it.
  test("A1: place labels stack above the traveler party", () => {
    const z = (sel) => Number((rule(sel).match(/z-index:\s*(\d+)/) || [])[1]);
    expect(z(".mapStoryMapOverlay")).toBeGreaterThan(z(".mapStoryTravelerParty"));
  });
});

describe("traveller names (R6 mapstory-A7)", () => {
  test("a surname-first catalogue name reads in display order, never as two names", () => {
    const story = { ...data, moves: data.moves.map((m) => ({ ...m, people: [{ slug: "anti-nephi-lehies", name: "Anti–Nephi–Lehies" }, { slug: "ammon-children", name: "Ammon, Children of" }] })) };
    const { container } = renderTile(story);
    expect(container.textContent).not.toMatch(/Ammon, Children of/);
    expect(container.textContent).toMatch(/Anti–Nephi–Lehies, Children of Ammon/);
  });
  test("displayPersonName inverts only the trailing 'X of' sort form", () => {
    expect(displayPersonName("Ammon, Children of")).toBe("Children of Ammon");
    expect(displayPersonName("Zoram, People of")).toBe("People of Zoram");
    expect(displayPersonName("Alma2")).toBe("Alma²");
    expect(displayPersonName("Lehi")).toBe("Lehi");
  });
});

describe("blind story audit 2026-10-20", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "../../Sampler.css"), "utf8");
  const rule = (sel) => {
    const i = css.indexOf(`${sel} {`);
    return i < 0 ? "" : css.slice(i, css.indexOf("}", i));
  };

  test("B2: a long beat dwells long enough to be read (scaled by words, capped)", () => {
    const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
    const short = playbackTiming({ description: "Eight years in the wilderness", ref: "1 Nephi 17:4" });
    const long = playbackTiming({ description: words(32), ref: "Mormon 1:6" });
    const huge = playbackTiming({ description: words(400) });
    expect(short.dwellMs).toBe(3200);
    expect(long.dwellMs).toBeGreaterThanOrEqual(7000);
    expect(huge.dwellMs).toBeLessThanOrEqual(9000);
  });

  test("B2: the map chunk is requested when the tile mounts, not when it scrolls in", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../MapStoryTile.js"), "utf8");
    expect(src).toMatch(/loadInner\s*=\s*\(\)\s*=>\s*\(innerChunk \|\|= import\("\.\/MapStoryTileInner"\)/);
    expect(src).toMatch(/React\.lazy\(loadInner\)/);
    expect(src).toMatch(/useEffect\(\(\)\s*=>\s*\{\s*loadInner\(\)/);
  });

  test("C5: the story title hover outranks the blanket tile-link reset", () => {
    expect(rule(".samplerTileInner .mapStoryTitle:hover")).toMatch(/text-decoration:\s*underline/);
  });

  test("C1: the eyebrow's touch hit area never reaches down over the title", () => {
    const m = css.match(/\.mapStoryTile \.tileHeading a::after \{([^}]*)\}/);
    expect(m).toBeTruthy();
    const bottom = Number((m[1].match(/bottom:\s*(-?[\d.]+)px/) || [])[1]);
    const margin = (css.match(/@media \(pointer: coarse\)[\s\S]*?\.mapStoryTile \.tileHeading \{ margin-bottom:\s*([\d.]+)px/) || [])[1];
    expect(-bottom).toBeLessThanOrEqual(Number(margin));
  });

  test("F2: '<n> places' clusters reach a 44px touch target", () => {
    const m = css.match(/\.mapStoryCluster::after \{[^}]*inset:\s*-([\d.]+)px 0/);
    expect(32 + 2 * Number(m[1])).toBeGreaterThanOrEqual(48); // 44 measured 38-43 live (sub-pixel + pill border)
  });

  test("A1: the traveller line is the beat card's foot, so a short beat's slack reads as card body", () => {
    expect(rule(".mapStoryStage .mapStoryTravelerText")).toMatch(/margin-top:\s*auto/);
  });

  test("H6: the tile credits the map artwork", () => {
    const { container } = renderTile();
    expect(container.querySelector(".mapStoryCredit").textContent).toMatch(/FARMS/);
  });
});

describe("blind story audit 2026-10-20 A1: the complete card has a foot", () => {
  test("lists the whole journey's travellers once each", () => {
    const story = {
      ...data,
      moves: [
        { ...data.moves[0], people: [{ slug: "lehi", name: "Lehi" }, { slug: "sariah", name: "Sariah" }] },
        { ...data.moves[1], people: [{ slug: "lehi", name: "Lehi" }, { slug: "nephi1", name: "Nephi1" }] },
      ],
    };
    const { container } = renderTile(story);
    act(() => { fireEvent.click(screen.getByLabelText("Next move")); });
    act(() => { fireEvent.click(screen.getByLabelText("Next move")); });
    act(() => { fireEvent.click(screen.getByLabelText("Next move")); });
    const live = container.querySelector(".mapStoryBeatLive .mapStoryComplete");
    expect(live).toBeTruthy();
    expect(live.querySelector(".mapStoryTravelerText").textContent).toMatch(/Lehi, Sariah, Nephi¹$/);
  });
});
