# Read headings and fax-index coverage audit (2026-11-29)

Data audit that turns two "needs-decision" ClickUp tickets into a precise, much smaller owner question. Method: read-only queries against the dev database / dev GraphQL API (no writes, nothing sensitive recorded).

## 1. Read headings (`lds_scriptures_headings`)

The Book of Mormon has **239 chapters** (verse ids 31103–37706). A heading row is keyed by the verse where a narrative section starts, so headings often fall mid-chapter ("Nephi₁ Sees the Arrival of Gentiles…" at verse id 31400).

| Language | Chapter-opening verses with a heading | Missing |
|---|---|---|
| en | 221 / 239 | 18 |
| ko | 221 / 239 (same 18) | 18 |
| fr, es | 0 / 239 | all — Read falls back to the English headings (`loadHeadings` en fallback) |

The 18 English/Korean chapters whose first verse has no heading row:

- 1 Nephi 14
- 2 Nephi 14, 19, 20
- Jacob 2
- Mosiah 14, 21
- Alma 3, 19, 26
- Helaman 10
- 3 Nephi 2, 5, 7, 16, 24
- Ether 7, 11

Most are **continuations** of the previous section's story (1 Nephi 14 continues the vision of ch. 13; 2 Nephi 19–20 continue Isaiah; Mosiah 14 continues the Isaiah 53 quotation), so they are probably intentional. Colophons are not stored in this table at all.

**Owner decision (2026-11-29): the 18 are intentional continuations; no heading work.** Still open: colophons (closing notes) are not stored in this table — is any colophon text expected to render, and where does it live?

## 2. Fax index coverage (`faxIndex(slug)` per edition)

Every edition's page index reaches the end of the book (max verse id ≈ 37,700) **except five editions that have no page-index entries at all, only an `offset`**:

| Edition | Entries |
|---|---|
| 1888, 1892, 1897, 1902, 1908 | **none** (offset 1) |
| printer | 463 (31103–37700) |
| 1830 / 1837 / 1840 / 1841 / 1842 | 588 / 619 / 571 / 642 / 573 |
| 1849–1877 (1854, 1866, …) | 563 each |
| 1879, 1879l, 1882, 1883, 1891, 1904, 1907s | 623 each |
| 1920 / 1981 / 2013 | 522 / 531 / 531 |
| poetic | 563 |

This is sharper than the ticket's "lacks entries past Mosiah": for the five editions above the viewer has no verse→page mapping, so those editions cannot resolve a verse to a page. The 1854 index is complete.

**Reduced owner question:** are 1888–1908 meant to be browse-only editions, or do they need index entries — and if so, who holds the page-to-verse data or scans?

## How to reproduce
Headings: join `lds_scriptures_verses` (chapter-opening verse per book/chapter) to `lds_scriptures_headings` by `verse_id` and `lang`. Fax: `{ faxIndex(slug: "<edition>") { pages offset } }` over the edition list from `{ fax { slug } }`.
