import { resetsToTopOnLanding, rowSlugDuringNoteLanding, deeplinkOpenSlugs } from "../pageLanding";

test("note deeplinks reset to the top while the host page resolves (audit commentary-D5)", () => {
  expect(resetsToTopOnLanding({ pageSlug: undefined, commentaryId: "1527009101" })).toBe(true);
  expect(resetsToTopOnLanding({ imageId: "42" })).toBe(true);
  expect(resetsToTopOnLanding({ pageSlug: "jesus" })).toBe(true);
});

test("row/section/fax deeplinks keep positioning themselves", () => {
  expect(resetsToTopOnLanding({ pageSlug: "jesus", textId: "74" })).toBe(false);
  expect(resetsToTopOnLanding({ pageSlug: "jesus", goToSection: "x" })).toBe(false);
  expect(resetsToTopOnLanding({ pageSlug: "jesus", faxVersion: "p" })).toBe(false);
});

test("the host row open does not rewrite a /commentary/:id URL while landing", () => {
  expect(rowSlugDuringNoteLanding({ resolvingNoteLink: true, slug: "jesus/74" })).toBeNull();
  expect(rowSlugDuringNoteLanding({ resolvingNoteLink: false, slug: "jesus/74" })).toBe("jesus/74");
});

test("a row open after the Page has unmounted never rewrites the URL (R6 commentary-E1)", () => {
  // Back from a /commentary/:id landing to /home while the host-row campaign
  // was still in flight: a late open must not replace /home with the row (or
  // the note) URL, which left a dead /commentary entry in history.
  expect(rowSlugDuringNoteLanding({ resolvingNoteLink: false, slug: "jesus/74", mounted: false })).toBeNull();
  expect(rowSlugDuringNoteLanding({ resolvingNoteLink: false, slug: "jesus/74", mounted: true })).toBe("jesus/74");
});

// ── deeplinkOpenSlugs: rows a textId deeplink renders open on first paint ──
const row = (slug, quotes = []) => ({ type: "N", narration: { text: { slug, quotes: quotes.map((q) => ({ slug: q })) } } });
const pageData = {
  sections: [
    { slug: "lehites/a", rows: [row("lehites/1"), { type: "O" }, row("lehites/2")] },
    { slug: "lehites/b", rows: [row("lehites/78", ["lehites/79", "lehites/80"]), row("lehites/11")] },
  ],
};

test("a textId deeplink opens its row on the first render (no post-render shift)", () => {
  expect(deeplinkOpenSlugs(pageData, { pageSlug: "lehites", textId: "1" })).toEqual(["lehites/1"]);
  expect(deeplinkOpenSlugs(pageData, { pageSlug: "lehites", textId: 2 })).toEqual(["lehites/2"]);
});

test("a quote target opens its host row first (DOM-ancestry order, like buildOpenList)", () => {
  expect(deeplinkOpenSlugs(pageData, { pageSlug: "lehites", textId: "79" })).toEqual(["lehites/78", "lehites/79"]);
});

test("bare-leaf alias resolves against full-path slugs without mis-matching /11 for /1", () => {
  const full = { sections: [{ rows: [row("reign-of-judges/zoramites/11"), row("reign-of-judges/zoramites/1")] }] };
  expect(deeplinkOpenSlugs(full, { pageSlug: "zoramites", textId: "1" })).toEqual(["reign-of-judges/zoramites/1"]);
});

test("no textId, no page data or no match opens nothing", () => {
  expect(deeplinkOpenSlugs(pageData, { pageSlug: "lehites" })).toEqual([]);
  expect(deeplinkOpenSlugs(null, { pageSlug: "lehites", textId: "1" })).toEqual([]);
  expect(deeplinkOpenSlugs(pageData, { pageSlug: "lehites", textId: "999" })).toEqual([]);
});
