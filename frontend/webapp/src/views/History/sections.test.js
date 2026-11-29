import { HISTORY_SECTIONS, getSection, pickRandom } from "./sections";

test("registry sections are in hub display order", () => {
  expect(HISTORY_SECTIONS.map((s) => s.key)).toEqual([
    "josephSmith",
    "witnesses",
    "translation",
    "reception",
    "lostPages",
    "nyPa1820s",
  ]);
});

test("lostPages is a live thumbnail-hero archive", () => {
  const s = getSection("lostPages");
  expect(s.status).toBe("live");
  expect(s.archive).toBe("lost-116-pages");
  expect(s.hero).toEqual({ type: "placeholder", icon: expect.anything() });
});

test("the overlapping josephNewYork placeholder is gone (KC, 2026-11-29)", () => {
  expect(getSection("josephNewYork")).toBeFalsy();
  expect(HISTORY_SECTIONS.some((s) => s.path === "/history/joseph-smith-new-york")).toBe(false);
});

test("every section has the required display + hero fields", () => {
  const HERO_TYPES = ["image", "witnesses", "placeholder", "randomThumb"];
  for (const s of HISTORY_SECTIONS) {
    expect(s.key).toBeTruthy();
    expect(s.title).toBeTruthy();
    expect(s.path).toMatch(/^\/history/);
    expect(s.blurb).toBeTruthy();
    expect(s.unit).toBeTruthy();
    expect(["live", "placeholder"]).toContain(s.status);
    expect(s.hero).toBeTruthy();
    expect(HERO_TYPES).toContain(s.hero.type);
  }
});

test("Translation is retitled to 'Translation Process'", () => {
  expect(getSection("translation").title).toBe("Translation Process");
});

test("hero descriptors carry the data each type needs", () => {
  expect(getSection("josephSmith").hero.src).toMatch(/joseph-smith\.jpg$/);
  expect(getSection("witnesses").hero.three).toHaveLength(3);
  expect(getSection("witnesses").hero.eight).toHaveLength(8);
  expect(getSection("translation").hero.icon).toBeTruthy();
  expect(getSection("reception").hero.archive).toBe("reception");
  expect(getSection("lostPages").hero.icon).toBeTruthy();
});

test("1820s-ny-pa section is wired to its archive and route", () => {
  const s = getSection("nyPa1820s");
  expect(s.path).toBe("/history/1820s-ny-pa");
  expect(s.archive).toBe("1820s-ny-pa");
  expect(s.hero.type).toBe("placeholder");
});

test("lost-116-pages section declares no facsimiles", () => {
  const s = getSection("lostPages");
  expect(s.path).toBe("/history/lost-116-pages");
  expect(s.archive).toBe("lost-116-pages");
  // No scans exist for this archive — hero must not be a thumbnail sampler.
  expect(s.hero.type).toBe("placeholder");
});

test("getSection resolves by key, null otherwise", () => {
  expect(getSection("reception").title).toBe("Reception History");
  expect(getSection("nope")).toBeNull();
});

test("pickRandom returns a member or null", () => {
  expect([1, 2, 3]).toContain(pickRandom([1, 2, 3]));
  expect(pickRandom([])).toBeNull();
  expect(pickRandom(null)).toBeNull();
});
