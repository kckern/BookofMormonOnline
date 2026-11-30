import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { ChapterNav, nextChapterIndex } from "../components/ChapterNav";

// Labels: book names resolve to the key itself in tests, so stub a dictionary
// with the real English book names (the chapter lookups need them).
const BOOKS = {
  "1_ne": "1 Nephi", "2_ne": "2 Nephi", jacob: "Jacob", enos: "Enos", jarom: "Jarom", omni: "Omni",
  w_of_m: "Words of Mormon", mosiah: "Mosiah", alma: "Alma", helaman: "Helaman", "3_ne": "3 Nephi",
  "4_ne": "4 Nephi", mormon: "Mormon", ether: "Ether", moroni: "Moroni",
};
beforeAll(() => {
  global.dictionary = Object.fromEntries(
    Object.entries(BOOKS).flatMap(([k, v]) => [[k, v], [`${k}_first`, v[0] === "1" || v[0] === "2" || v[0] === "3" || v[0] === "4" ? v.slice(0, 3) : v[0]]])
  );
});
afterAll(() => { delete global.dictionary; });

const renderNav = (chapterRef = "1 Nephi 3", onChapterClick = vi.fn()) =>
  render(
    <MemoryRouter>
      <ChapterNav chapterRef={chapterRef} onChapterClick={onChapterClick} />
    </MemoryRouter>
  );

const links = () => screen.getByRole("navigation").querySelectorAll("a.chapter-box");
const tabStops = () => [...links()].filter((a) => a.getAttribute("tabindex") === "0");

test("the chapter grid is a named nav landmark with ONE Tab stop: the current chapter", () => {
  renderNav("1 Nephi 3");
  const nav = screen.getByRole("navigation", { name: "Chapters" });
  expect(nav).toBeInTheDocument();
  expect(links()).toHaveLength(239);
  expect(tabStops()).toHaveLength(1);
  expect(tabStops()[0]).toHaveAttribute("aria-label", "1 Nephi 3");
  expect(tabStops()[0]).toHaveAttribute("aria-current", "page");
});

test("Tab crosses the whole grid in one stop (was 239)", () => {
  render(
    <MemoryRouter>
      <button>before</button>
      <ChapterNav chapterRef="Alma 32" onChapterClick={vi.fn()} />
      <a href="#text">first verse</a>
    </MemoryRouter>
  );
  screen.getByText("before").focus();
  userEvent.tab();
  expect(document.activeElement).toHaveAttribute("aria-label", "Alma 32");
  userEvent.tab();
  expect(document.activeElement).toHaveTextContent("first verse");
  userEvent.tab({ shift: true });
  expect(document.activeElement).toHaveAttribute("aria-label", "Alma 32");
});

test("chapter cells are named by chapter, not by their glyph (desk review H12)", () => {
  renderNav();
  expect(links()[0]).toHaveAttribute("aria-label", "1 Nephi 1");
  expect(screen.getByRole("link", { name: "Alma 32" })).toBeInTheDocument();
});

test("arrow keys move focus and the Tab stop; the keydown does not reach Read's shortcuts", () => {
  const onDoc = vi.fn();
  document.addEventListener("keydown", onDoc);
  renderNav("1 Nephi 3");
  const start = tabStops()[0];
  start.focus();
  fireEvent.keyDown(start, { key: "ArrowRight" });
  expect(document.activeElement).toHaveAttribute("aria-label", "1 Nephi 4");
  expect(tabStops()).toHaveLength(1);
  expect(tabStops()[0]).toBe(document.activeElement);
  fireEvent.keyDown(document.activeElement, { key: "ArrowLeft" });
  fireEvent.keyDown(document.activeElement, { key: "ArrowLeft" });
  expect(document.activeElement).toHaveAttribute("aria-label", "1 Nephi 2");
  fireEvent.keyDown(document.activeElement, { key: "End" });
  expect(document.activeElement).toHaveAttribute("aria-label", "Moroni 10");
  fireEvent.keyDown(document.activeElement, { key: "Home" });
  expect(document.activeElement).toHaveAttribute("aria-label", "1 Nephi 1");
  // Read's document listener would otherwise change chapter on Left/Right
  expect(onDoc).not.toHaveBeenCalled();
  document.removeEventListener("keydown", onDoc);
});

test("Enter on a cell still navigates via the link (click handler)", () => {
  const onChapterClick = vi.fn();
  renderNav("1 Nephi 3", onChapterClick);
  fireEvent.click(screen.getByRole("link", { name: "Alma 32" }));
  expect(onChapterClick).toHaveBeenCalledWith("Alma 32");
});

test("nextChapterIndex: Up/Down pick the nearest cell in the adjacent visual row", () => {
  // 3 columns x 3 rows, 10px cells
  const rects = Array.from({ length: 8 }, (_, i) => ({ top: Math.floor(i / 3) * 10, left: (i % 3) * 10, width: 10 }));
  expect(nextChapterIndex("ArrowDown", 1, 8, rects)).toBe(4);
  expect(nextChapterIndex("ArrowUp", 4, 8, rects)).toBe(1);
  expect(nextChapterIndex("ArrowDown", 5, 8, rects)).toBe(7); // short last row: nearest
  expect(nextChapterIndex("ArrowUp", 0, 8, rects)).toBe(0);   // top row stays
  expect(nextChapterIndex("ArrowDown", 2, 8, [])).toBe(3);     // no layout: one step
  expect(nextChapterIndex("ArrowRight", 7, 8)).toBe(7);        // clamped
  expect(nextChapterIndex("Tab", 3, 8)).toBeNull();            // Tab leaves the grid
});
