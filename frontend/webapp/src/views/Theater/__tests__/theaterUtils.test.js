import { buildCommentQueue, artOpacity } from "../theaterUtils";

// Comment ids embed a 3-digit source id at string index 5..7
// e.g. "10000192001" → source 192
const com = (sourceId, preview, n = "001") => ({
  id: `10000${sourceId}${n}`,
  title: `t${sourceId}`,
  preview,
});

test("keeps normal sources, drops excluded sources and empty previews", () => {
  const coms = [
    com("099", "a normal comment"),
    com("041", "excluded source"),        // hardcoded exclusion list
    com("100", "   "),                    // empty preview
    com("101", "another normal comment"),
  ];
  const result = buildCommentQueue(coms, [], 100);
  const ids = result.map(c => c.id).sort();
  expect(ids).toEqual([com("099", "x").id, com("101", "x", "001").id].sort());
});

test("note sources pass even when blacklisted", () => {
  const coms = [com("192", "a study note")];
  const result = buildCommentQueue(coms, [192], 100);
  expect(result.length).toBe(1);
});

test("blacklisted sources are dropped", () => {
  const coms = [com("055", "blacklisted comment")];
  expect(buildCommentQueue(coms, [55], 100)).toEqual([]);
});

test("caps the queue at one comment per 5 seconds of duration", () => {
  const coms = Array.from({ length: 10 }, (_, i) =>
    com("099", `comment number ${i}`, String(i).padStart(3, "0"))
  );
  // 25 seconds → at most 5 comments
  expect(buildCommentQueue(coms, [], 25).length).toBeLessThanOrEqual(5);
});

describe("artOpacity", () => {
  // read-theater audit 2026-11-30: the Illustrations panel was a black void
  // before Play because the art sat at opacity 0 at time 0.
  test("shows the first image as a poster before anything plays", () => {
    expect(artOpacity({ currentTime: 0, currentDuration: 30, posterMode: true })).toBe(1);
  });
  test("fades in over the first two seconds of a passage", () => {
    expect(artOpacity({ currentTime: 0, currentDuration: 30 })).toBe(0);
    expect(artOpacity({ currentTime: 1, currentDuration: 30 })).toBe(0.5);
    expect(artOpacity({ currentTime: 10, currentDuration: 30 })).toBe(1);
  });
  test("the poster passage does not blink out when Play starts", () => {
    expect(artOpacity({ currentTime: 0.1, currentDuration: 30, skipFadeIn: true })).toBe(1);
  });
  test("fades out over the last two seconds", () => {
    expect(artOpacity({ currentTime: 29, currentDuration: 30 })).toBe(0.5);
    expect(artOpacity({ currentTime: 29, currentDuration: 30, skipFadeIn: true })).toBe(0.5);
  });
});
