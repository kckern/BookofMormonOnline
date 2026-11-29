// Mirror of webapp/src/views/History/narratives.js (the Next image does not ship the
// webapp tree). test/unit/history-parity.test.ts fails if the two drift.
export interface Narrative { key: string; title: string; gap?: string; blurb?: string }

export const LOST_PAGES_NARRATIVES: Narrative[] = [
  { key: "lehi-exodus-passover", title: "A Passover setting for Lehi's exodus" },
  { key: "lehi-tabernacle", title: "Lehi's tabernacle in the wilderness" },
  { key: "tribal-lineages", title: "The tribes of Lehi: Ishmael and Zoram of Ephraim" },
  { key: "nephi-conquest", title: "Nephi's conquest and the sword of Laban" },
  { key: "nephi-temple", title: "Nephi's temple, the relics, and the ark" },
  { key: "lost-middle-period", title: "The lost middle period and Aminadi", gap: "No external source records this period. Everything known of Aminadi comes from a single backward reference in Alma 10:2." },
  { key: "mosiah-interpreters", title: "Mosiah₁ and the Jaredite interpreters" },
  { key: "people-of-muloch", title: "The people of Muloch" },
  { key: "book-of-benjamin", title: "The Book of Benjamin" },
  { key: "manuscript-scale", title: "How much was lost" },
];
