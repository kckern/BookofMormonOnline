import { describe, it, expect } from "vitest";
import { resolveReadParams, initializeChapterData } from "../scriptureUtils";

// /read/1-nephi/1 used to resolve to an empty chapterRef and sit on the
// skeleton forever (read-theater audit 2026-11-30).
describe("resolveReadParams", () => {
  it("keeps the canonical chapter + verse form", () => {
    expect(resolveReadParams("alma.32", "21", "en")).toEqual({ bookCh: "alma 32", verseNum: "21" });
    expect(resolveReadParams("1.nephi.1", undefined, "en")).toEqual({ bookCh: "1 nephi 1", verseNum: undefined });
  });

  it("reads a book-only first segment's second segment as the chapter", () => {
    expect(resolveReadParams("1-nephi", "1", "en")).toEqual({ bookCh: "1-nephi 1", verseNum: undefined });
    expect(resolveReadParams("words-of-mormon", "1", "en")).toEqual({ bookCh: "words of mormon 1", verseNum: undefined });
  });

  it("accepts hyphenated chapter slugs", () => {
    expect(resolveReadParams("ether-6", "8", "en")).toEqual({ bookCh: "ether-6", verseNum: "8" });
  });

  it("opens chapter 1 of a bare book", () => {
    expect(resolveReadParams("enos", undefined, "en")).toEqual({ bookCh: "enos 1", verseNum: undefined });
  });

  it("falls back to 1 Nephi 1 for an unknown slug instead of an empty ref", () => {
    expect(resolveReadParams("nonsense", "4", "en").bookCh).toMatch(/1 Nephi 1/);
  });

  it("leaves a bare /read to the caller", () => {
    expect(resolveReadParams(undefined, undefined, "en").bookCh).toBeNull();
  });
});

describe("initializeChapterData", () => {
  it("gives /read/1-nephi/1 a real chapter with neighbours", () => {
    const d = initializeChapterData({ params: { bookCh: "1-nephi", verseNum: "1" } });
    expect(d.initChapterRef).toBe("1 Nephi 1");
    expect(d.initHighlightedVerses).toBeNull();
    expect(d.initChapterVerseIds.length).toBe(20);
    expect(d.initNextChapter).toBe("1 Nephi 2");
  });

  it("still highlights the verse for /read/alma.32/21", () => {
    const d = initializeChapterData({ params: { bookCh: "alma.32", verseNum: "21" } });
    expect(d.initChapterRef).toBe("Alma 32");
    expect(d.initHighlightedVerses).toHaveLength(1);
  });
});
