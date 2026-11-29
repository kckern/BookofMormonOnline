# History section: design assessment and target design

**Date:** 2026-11-28
**Status:** recommendation for KC; nothing implemented, nothing committed
**Scope:** `/history` and everything under it in the CRA app (`frontend/webapp/src/views/History/`, the `history` popup in `_Common/PopUp.js`, the `/history/:slug` `EntityPage`), with notes on the Home tiles that reuse the same content and on the Next SSR pages a redesign would touch.
**Asked:** "the design of the History section for JS, witnesses, NY, etc. needs work; what do you recommend?"

---

## 0. Verdict in five lines

1. The section is **three different products wearing one breadcrumb**: a person page with a life heatmap (Joseph Smith, single witness), a year-bucketed card feed with a `<select>` (Translation, Lost Pages, NY/PA), and a 2015-era year button bar (Reception). The hub promises a coherent archive; the sub-pages do not deliver one.
2. The **card is good and the document view is weak**. `HistorySourceCard` is the best-designed thing here (quote-led, attributed, cited). The thing it opens, the document popup / `/history/:slug` page, is an unstyled text dump with no breadcrumb, no neighbours, no facsimile, no way onward. The reader's journey ends at the most important screen.
3. **Data unevenness is the real design problem.** Translation has no money quotes and free-text dates ("Invalid date" chips on the first screen); NY/PA has zero rows; witnesses has corrupt dates; `source` vs `author` is split by archive. Every visual fix on top of this will look uneven until the content model is normalised. The field reference (`docs/reference/history.md`) already says this; the pages have not caught up.
4. **House-rule violations are concentrated, not diffuse**: the heatmap palette (blue event marker, GitHub greens, purple, red), the blue "In his own words" badge, Bootstrap `color="info"` year buttons on Reception, and roughly 40 hardcoded English strings. All fixable in one pass.
5. Recommended target: **one archive template with three "lenses"** (by person, by time, by editorial order) plus **one document template**, driven by `sections.js` + a small per-archive content contract. Six collections, two page templates, one card, one heatmap-or-strip. Phases below; Phase 1 (document view + palette + strings) is the highest-value, lowest-risk step and does not touch SSR.

---

## 1. What I verified vs. what I assumed

**Verified (read code, ran against dev):**
- All History files listed in the brief, `Routes.js` (lines 204–240), `config/features.yml` flags, `frontend/next/app/history/*` and `frontend/next/lib/history.ts`.
- Live data on the dev GraphQL (`:5006`, read-only) on 2026-11-28:

  | archive | docs | years | money_quote | thumb `id` | principals | notes |
  |---|---|---|---|---|---|---|
  | reception | 580 | 1829–1844 | 574 | 580 | 1 | only archive with `source` + facsimile pages |
  | witnesses | 360 | 1829–1973 | 211 | 0 | 43 | 106 first-person; `date` corrupt on many rows (witnessSources.js works around it) |
  | translation | 155 | 1827–1998 | **0** | 155 (assets 404; card hides thumb on error) | 103 | `date` is free text: 60 rows like `Apr 11, 1895`, 33 like `1838 - 1839` → "Invalid date" chips |
  | joseph-smith-statements | 26 | 1830–1892 | 26 | 0 | 1 | 3 posthumous rows |
  | lost-116-pages | 24 | 1828–1924 | 15 | 0 | 9 | the only archive with `narrative`, `proximity`, `attestation`, `provenance_chain` |
  | 1820s-ny-pa | **0** | — | — | — | — | dark in prod (`flags.history1820s: 0`); empty in dev too (same DB) |

- Screenshots at desktop 1440 and phone 390, light and dark, of the hub, Joseph Smith, Witnesses index, David Whitmer and Martin Harris, Translation, Reception, Lost 116 Pages, NY/PA, the document popup, the standalone document page and `/matters/narrative` for comparison. Saved under `docs/audits/home-discover-audit-2026-10-15/tiles/history-2026-11-28/` (gitignored; not committed). Drivers: `scratchpad/history-look.mjs`, `docpage-look.mjs`, `extra-look.mjs` (built on `scripts/home-audit/tileharness.mjs`).
- Measured: heatmap cells are 9×9 px on desktop and 12×9 px on phone (720 cells for Whitmer). Full-page heights: Whitmer 18,410 px desktop / 39,764 px phone; Translation 16,841 / 44,318. No horizontal overflow on any page (docW == vw at 390).

**Assumed / not verified:**
- How rows get into `bom_xtras_history`. The git history (`618cdd22`, KC, 2026-08-28) shows archives arrive as DB rows plus frontend tables; there is no ingest script in `backend/scripts/` for history. I assume KC authors rows outside this repo (the private workspace repo is mentioned in older audits) and applies them with the admin credential through the tunnel.
- Korean host parity for History: I did not load the `ko` host. The strings problem is visible from code alone.
- Prod behaviour of the dark 1820s route (`HIDE_HISTORY_1820S` → `HistoryRedirect`) was not exercised; the test in `4761bb50` covers it.
- The 2026-07-18 witnesses UX audit marks itself resolved; I spot-checked the outcomes in the screenshots (date handling, a11y live region, month-strict filter) and did not re-audit them.

---

## 2. Prior design work: what still stands, what is stale

| Document | Standing |
|---|---|
| `specs/2026-08-09-history-hub-redesign.md` + `plans/2026-07-29-history-hub-redesign.md` | **Stands as built.** Masthead, split cards, 4:3 clamp, witness mosaic, live `COUNT · RANGE` signal, placeholder cards. Two things in it are now wrong: it names `#345496` "house blue" (since rejected) and it still lists four collections (there are six plus a placeholder). The "Translation tile gapes" problem it solved has come back in a milder form: the icon placeholder hero now sits on three of seven cards (Translation, Lost Pages, NY/PA) and reads as "no content here". |
| `plans/2026-08-07-history-translation.md` + spec | **Stands structurally** (the shared `HistoryArchiveFeed` is the right seam and later archives reused it) but its visual assumptions are stale: `#345496` year headers (now gray), the Translation data was believed to have money quotes (it has none), and it assumed `date` was ISO (it is free text). |
| `plans/2026-08-07-history-archive-tiles.md` | **Stands.** `ArchiveDocTile` is the Home-side twin of `HistorySourceCard`; the Home audit scored History/Witness tiles 4/4 on belonging. Open P2/P3 items from that audit remain open: no breadcrumb on `/history/:slug` (D3; partially fixed by `EntityPage`'s back control but there is still no `History › Collection` crumb), Translation tile deep-links to the feed not the doc (C4), three tab stops to one URL (G2). |
| `plans/2026-07-17-witnesses-data-model.md`, `audits/2026-07-18-witnesses-view-ux-audit.md`, `plans/2026-07-18-witnesses-view-ux-fixes.md`, `plans/2026-07-23-witness-quote-attribution*.md` | **Stand.** The archive-polymorphic date resolution (`witnessSources.js`), two-voice attribution (`quote_is_witness_voice`), month-strict heatmap filter and the a11y work are correct and should be kept. The design memo's claim that witnesses are "the" template is what this doc revisits. |
| `plans/2026-07-23-single-witness-layout-redesign.md` | **Partly superseded.** Tasks 1–5 (hero rail, facts, CSS grid) shipped. Tasks 6–9 (replace the 615-line month heatmap with a one-row `WitnessLifeStrip`, delete the legend) **did not ship**; the heatmap and its legend are still live and the Masonry import is still there. That plan's reasoning is still right and is adopted below. |
| `specs/2026-05-13-witnesses-sources-archive.md` | Historical; the archive it describes exists. |
| `docs/superpowers/specs/2026-08-18-lost-116-pages-archive-tile.md` | Shipped. The 1820s spec it cross-references (`docs/specs/2026-08-18-1820s-ny-pa-archive.md`, cited in `NyPa1820s.js`) **does not exist in the repo**; `places.js` and the `groupBy="place"` wiring are the only record of its intent. |
| `audits/2026-10-15-home-discover-tile-audit.md` | The History-related P2/P3 rows (D3, A3, G2, C4) are still open. |
| `docs/reference/history.md` | Accurate and the single most useful document here. Its per-archive fill table should become the acceptance test for the content contract in §4.3. |

---

## 3. What is weak or inconsistent today

Evidence references are screenshot basenames in the folder above.

### 3.1 Information architecture
- **Three page shapes for one kind of thing.** Joseph Smith is a single-witness page without the witness nav; Translation/Lost Pages/NY/PA are feeds; Reception is a year button bar with a different Masonry breakpoint table and its own Markdown intro. A reader who learns one page learns nothing about the next.
- **People are not an axis.** David Whitmer has 106 accounts, Martin Harris 66, Oliver Cowdery 40, but Translation's 103 "voices" are a `<select>` of names with counts, witnesses' voices are portraits, Joseph Smith is a page, and nobody else is a page. Lucy Mack Smith (10 accounts) and Emma Smith (3) are witnesses with pages; "Joseph Smith, Jr." appears as a principal in the witnesses archive (10 rows) but his page shows only the 26 statements. There is no notion of "this person, across archives".
- **Places and time are not axes either**, except inside one page each (places only in the empty NY/PA page; time only as per-page buckets). Nothing links a reception notice from Painesville 1831 to Joseph's statements from 1831.
- **The hub overpromises.** Masthead copy is hardcoded "Five collections … with more on the way" while the grid shows six live cards and one "Coming Soon" (seven in dev). `sections.js` carries both `nyPa1820s` (flagged) and a separate `josephNewYork` placeholder that overlaps it in subject; one of the two should go.
- **Entry from Home is fine, exit is broken.** Tile → page works. Document → anything else does not: the document page's only controls are two "History" back links (one above, one below the text).

### 3.2 Page templates and density
- **Translation at first paint** (`desktop-desktop-light-translation-viewport.png`): three identical gray cards whose teaser and "document title" are the same sentence repeated, "Invalid date" chips, "1 Jan 1828" for a year-only date, identicon squares as avatars, 155 cards in 12 decade groups behind a `<select>` of 104 options. 44,000 px tall on a phone. This is the weakest page and it is the second tile on the hub.
- **Witness/Joseph pages are top-heavy.** Breadcrumb → portrait rail → stats line → heatmap → "Hover a cell for details" box → after-death chips → legend → decade heading → cards. On a phone the first card is below ~1,900 px (`phone-light-whitmer-viewport.png` shows no card in the first viewport). The 2026-07-23 plan's diagnosis stands: the sources should own the page.
- **Masonry is still used on four pages** despite the 2026-07 decision to drop it; the Witness page has a 4/3/2/1 column table that puts 4 columns beside a 280 px rail at 1600+.
- **Lost Pages reads well** (narrative headings, gap text, facets) but a single card per narrative in a 4-column Masonry leaves three empty columns (`crop-desktop-desktop-light-lost116.png`). It wants a single column of wider cards, or a two-column reading layout, not a grid.
- **Reception**: the button bar is Bootstrap `btn-round` + `color="info"` (`History.css` + reactstrap theme), 17 buttons that wrap to three rows on a phone with no indication which year is current beyond a gray fill. Its tooltip shows a random mini quote per year: a nice idea buried in a hover.

### 3.3 Quotes, sources and attribution
- The card's attribution logic is right for witnesses (`— Speaker` when first-person, `Speaker:` prefix when reported) but is **misapplied on Joseph Smith**: `attributeReporter()` forces `quote_is_witness_voice: true` for every reported statement, so Lucy Mack Smith's recollection gets the **"IN HIS OWN WORDS"** badge next to "— Lucy Mack Smith" (`crop-desktop-desktop-light-joseph.png`, second card). That is a factual mislabel on a page about sources.
- **Translation has no quotes**, so the card falls back to teaser-as-lead and the document title repeats the teaser. The archive does carry `quote_speaker` for all 155 rows, which the card then has nothing to attach to.
- **Reception quotes are unattributed by design** (the paper is the source) and the second Paul Pry card quotes its own citation as the money quote (`crop-desktop-desktop-light-reception.png`, card 2): a data-curation error the design cannot hide.
- **Citations are inconsistent in position and weight**: inside the card footer (gray, small), repeated verbatim in the popup as an italic line, and again in the standalone page as body text with no styling at all.
- **The identicon** (random pixel art seeded by slug) is the only "image" most cards have. It carries no meaning and visually competes with real portraits and facsimiles. On the Translation page nine of nine first-screen cards lead with it.

### 3.4 The document view (popup and `/history/:slug`)
- Popup (`desktop-desktop-light-doc-popup.png`): title, quote, teaser, citation, transcript. No breadcrumb, no collection name, no date chip, no "next/previous in this collection", no facsimile for reception documents in this variant, no external `link`, no principal/place/narrative tags. Close returns to the page (good; history handling was fixed in July).
- Standalone page (`desktop-desktop-light-doc-page.png`, reached from Home tiles and from search engines after SSR hydration): same content, less styling, two "History" links, quote not visually distinct from body text, 900 px tall on a 1440 screen, no path onward. Phone version is identical.
- This is the page a crawler's visitor lands on. It is the single highest-value screen to fix.

### 3.5 The heatmap
- Palette is off-brand and the only place blue survives in History: event marker `#1565c0`, GitHub greens `#c6e48b…#196127`, purple `#7b1fa2`, red `#c62828` (`WitnessLifeHeatmap.css` tokens). The legend has seven swatches.
- 9×9 px cells (12×9 on phone) are below any tap target; the `(pointer: coarse)` rule raises the floor to 12 px, still a third of 44. "Hover a cell for details" is shown on touch devices.
- The component is 615 lines, with a self-measuring ResizeObserver loop its own comments warn about. It answers a real question ("when did this person talk about this, and how much after the fact?") but costs ~450 px of the first viewport to do it. Joseph Smith's grid is 19 placed sources over 16 years: 192 cells for 19 marks.
- The witness life strip proposed in July (one row per year, density-coloured, click a year → month chips) is the right replacement: same information, one line high, 44 px targets, no legend.

### 3.6 Mobile
- No horizontal overflow anywhere (verified). Single column holds.
- Tap targets: heatmap cells (above), reception year buttons (~44 px wide but tight), the breadcrumb dropdown caret, the `<select>`; the harness counted 12–15 sub-32 px interactive elements per page, most in the global chrome.
- Page length is the mobile problem: 40k px feeds with no "jump to decade", no sticky filter, no count-before-you-scroll. The `<select>` filter scrolls away immediately.
- The phone bottom nav overlaps content on every page; that is app-global, not History's.

### 3.7 Empty and partial states
- NY/PA renders a centred "This collection is still being assembled. Check back soon." (hardcoded) under a full masthead. Honest, but it is also what a reader sees if the fetch fails.
- A filter that matches nothing offers "Show all" (good). Witness with no `principalNames` (Hussey/Vandruver) shows "No sources available for this witness." with no hint why; its index tile has no age chip and no indication it is a dead end.
- The hub's signal line uses `year` (recording year), so Joseph Smith reads "1830–1892" on a card about a man who died in 1844; the Next SSR description does the same arithmetic. Should use `event_year` when present or say "recorded 1830–1892".

### 3.8 Consistency with Home tiles and Matters
- Home: `ArchiveDocTile` and `HistorySourceCard` share the quote treatment and read as siblings; fine. Tiles deep-link to `/history/<slug>` (reception) or to the person page with `/:source` (witness/JS) — two different landing experiences for one kind of content.
- Matters (`desktop-desktop-light-matters-compare.png`): index title with group name and count in the H1, chip filters in a bar with "N Results · Clear All", uniform portrait cards, `‹ Matters` crumb top-left, detail pages via `EntityPage`. History should borrow exactly three things from it: the **filter bar with chips and a live count** instead of a `<select>`, the **H1 with scope and count**, and the **EntityPage detail pattern with a real breadcrumb**. It should not borrow the image-card grid; History's unit is a quotation, not a picture.

### 3.9 House rules, counted
- Blue: `--hm-event` / `--hm-event-dark` (heatmap), `.firsthand-badge` `#0d47a1` + `#64a5e8` dark, reactstrap `color="info"` on Reception buttons. Nothing else in `views/History/*.css` is blue (verified by colour grep).
- Strings: `label()`/`labelOr()` is used for page titles and date formats only. Hardcoded English in `sections.js` (titles, blurbs, signal), `HistoryHub.jsx` (masthead), `HistoryArchiveFeed.jsx` (Voice, All voices, Undated, Other, empty states), `Witnesses.js` (group headings, subtitles, facts labels, filter chips, the two testimonies), `JosephSmith.js`, `WitnessLifeHeatmap.js` (legend, hints, month names), `HistorySourceCard.jsx` (facet labels, "In his own words"), `places.js`, `narratives.js`. Roughly 40 keys' worth. The Korean host currently shows an English History section.
- `prefers-reduced-motion`: no History stylesheet references it; the hub card hover translate and the Masonry reflow are the only motion, so the exposure is small but the rule is unmet.
- Dark mode: hub, card and feed have dark rules; `Witnesses.css` and `History.css` have none of their own (they rely on `assets/theme/scss/darkmode/_history.scss`). Dark screenshots render acceptably; the heatmap's light placeholder heroes glare white on the dark hub (`desktop-desktop-dark-hub-viewport.png`, Translation/Reception cards).
- No external images: all portraits and facsimiles are on `assetUrl`; compliant.

---

## 4. Target design

### 4.1 Principles
1. **The unit is the attributed source**, not the collection, person or year. Everything is a way of arranging sources.
2. **Two page templates, three lenses.** An *Archive page* arranges a set of sources by one lens (person · time · editorial order). A *Document page* shows one source with its neighbours. The hub is a list of archive pages. That is the whole section.
3. **Portraits where there is a person, facsimiles where there is a scan, nothing where there is neither.** Retire the identicon.
4. **Density follows the archive**: 580 newspaper notices want a dense grid and a year axis; 24 lost-pages sources want a reading column; 26 statements want a single list.
5. **Say what the data is.** "Recorded 1870, recalling 1829", "no month known", "reported by", "first-person" are content, not chrome. The facets built for Lost Pages (`proximity`, `attestation`, `provenance_chain`) generalise to every archive and should be the attribution vocabulary everywhere.

### 4.2 Templates and components

**A. `HistoryHub`** (keep; tighten)
- Masthead text from labels; lede derived from the live count of visible sections, not hardcoded.
- Drop the separate `josephNewYork` placeholder; fold its intent into `nyPa1820s`. One "coming soon" at most, and only when its page can say what it will hold.
- Placeholder hero: replace the faded icon with a typographic hero (a short dated quote from the archive on the paper field, or the archive's date range in large serif) so a card without imagery still looks like content. Dark-mode: paper field darkens.
- Signal line uses `event_year` where present.

**B. `ArchivePage`** (new; one component replacing `HistoryArchiveFeed`, `History.js`, the `SingleWitness` shell and `JosephSmith.js`)
- Header: `History › Collection [› Person]` crumb; H1 with scope and live count (Matters pattern); one-sentence blurb; optional `intro` Markdown (Reception already has one in the DB).
- **Rail** (desktop left, phone top, collapsible): present only when the lens has a subject. Person lens: portrait, facts (born / age at event / died / excommunicated), one line of context, **life strip** (see D). Place lens: a small map crop or place facts. Time/editorial lens: no rail.
- **Filter bar** (sticky on phone): chips with counts for the archive's secondary dimensions (voice, place, narrative, proximity, first-person only), plus the current time or group filter as a dismissible chip, and `N sources · Clear`. Replaces every `<select>`, the Reception button bar and the witness filter chip.
- **Groups**: ordered sections (year, decade, narrative, place, witness group) with a heading and optional blurb or gap text, rendered as a **CSS grid** whose column count is a template parameter (`dense` 3→1 for reception, `reading` 2→1 for everything else). Masonry goes.
- **Jump bar** on long archives: the group headings as an in-page nav (year ticks for Reception, decades for witnesses) rendered once near the top and in the sticky bar on phone; this absorbs the heatmap's "click to filter" job.
- Deep link `/:source` opens the document over the page exactly as today (keep the `replaceSlug` Back behaviour).

**C. `HistorySourceCard`** (keep; adjust)
- Remove `Identicon`. Header shows: date chip (precision-aware: "1870", "May 1870", "26 Jun 1829", "c. 1838–39"), the **voice** (portrait thumb when the speaker is a known person, else none), and the venue (`source`) for published items.
- Attribution rule, unchanged for witnesses, fixed for Joseph Smith: first-person badge only when `quote_is_witness_voice` is true **and** the speaker is the page's subject. Badge recoloured to neutral ink on paper with a gold rule.
- Facets (`proximity`, `attestation`) rendered on every archive when present; `provenance_chain` only in the document view.
- Footer: document title + citation, one style.
- Variants collapse to one; `variant="witness" | "reception"` becomes `showVenue` derived from data.

**D. `LifeStrip`** (new; replaces `WitnessLifeHeatmap` as the 2026-07-23 plan specified)
- One row per life: years as ≥ 12 px columns on desktop and ≥ 8 px on phone, density as four gray tones, the witness event and death as on-axis ticks in ink, excommunication as a hollow tick, posthumous accounts as a separate short row labelled "after death". Click a year → month chips appear under the strip → filter. Inline five-swatch key, no legend, no hover box. Reduced-motion: no transitions.
- Same `witnessSources.js` date logic beneath it.
- ARIA: a labelled listbox of years; the roving-tabindex grid work from July is retired with the grid.

**E. `DocumentPage`** (new body for both the popup and `/history/:slug`, replacing `HistoryBody`)
- Crumb: `History › Collection [› Person]` derived from `doc.archive` + `principal` (the data already carries both; the SSR page uses the same derivation).
- Masthead: date chip with precision; voice (portrait + name, linked to their person page when one exists); venue; title.
- The money quote large, with `mini_quote` highlight, attribution line, first-person badge where true.
- Facsimile strip when `id`/`pages` exist (reception), above the transcript on phone, beside it on desktop.
- Teaser (editorial summary) then transcript; citation as a proper `<cite>` block; external `link` as "View at source".
- Facets + provenance chain row.
- **Neighbours**: previous/next in the current ordering, and "More from <voice>" / "More in <year>" links. This is what turns a dead end into a reading path and is the main reason the document view needs the archive context passed in (popup has it; standalone page derives it from `archive`).
- Popup keeps the dialog chrome; the body is the same component.

**F. `sections.js` → archive registry** (keep file; extend)
Each section declares: `archive`, `title/blurb` **label keys**, `unit`, `lens` (`person | time | editorial`), `density`, `groups` (table for editorial lenses; `year | decade | auto` for time), `filters` (which fields become chips), `subjects` (for person lenses: the people table that `Witnesses.js` holds inline today), `hero`, `flag`. `HISTORY_COLLECTIONS` in `frontend/next/lib/history.ts` mirrors the subset SSR needs; keep them in lockstep by test.

### 4.3 Content contract (what each archive must carry for the templates to render evenly)

| Field | Required by | Current gaps |
|---|---|---|
| `date` in `YYYY` / `YYYY-MM` / `YYYY-MM-DD` **or** `date_precision` + `date_start`/`date_end` for ranges | date chip, strip, time lens | translation (free text, 116/155 rows), witnesses (76 corrupt rows, handled in code) |
| `event_date`/`event_year` | "recalling 1829", hub signal | reception has none (fine: notice date = event) |
| `money_quote` + `mini_quote` (verbatim excerpt) | card lead, Home tiles | translation 0/155; witnesses 149/360 missing; lost-pages 9/24 missing |
| `quote_speaker` + `quote_is_witness_voice` | attribution | reception by design none; joseph-smith none (derived from `author`) |
| `principal` (subject) and `author` (reporter); `source` only for venue | voice, rail, person lens | reception puts venue in `source`, 60 rows duplicate it into `author`; others never fill `source` |
| `proximity`, `attestation`, `provenance_chain` | facets | only lost-pages; could be backfilled mechanically for most rows (contemporaneous vs recollection is derivable from `date` vs `event_date`) |
| `place` (key into `places.js`) | place lens | only intended for 1820s; witnesses rows could carry it (Fayette, Richmond Mo., Kirtland) |
| `id`/`pages`/`aspect` | facsimile | reception only; translation has `id` without assets, which should be nulled |
| person table (`slug`, name, dates, portrait, `principalNames`) | person lens | lives inline in `Witnesses.js`; move to `people.js` beside `places.js` and add Joseph Smith, Lucy, Emma, scribes |

The document view and card should **degrade visibly but honestly** when a field is missing (no quote → teaser lead, no date → "undated", no portrait → no avatar), which they mostly do already; the contract is there so the gaps get filled rather than designed around forever.

### 4.4 How a reader moves
- Hub → archive (lens chosen by the archive) → document → neighbour / voice / year → back to archive with filter applied.
- Person page is an archive page with the person lens and `principalNames` filter; so Joseph Smith becomes `/history/people/joseph-smith`? **No**: keep existing URLs (`/history/joseph-smith`, `/history/witnesses/:witness`) because they are crawlable and linked from Home; implement them as the same template with different registry entries. New person pages (Lucy Mack Smith across archives) can wait for a decision (§7).

---

## 5. NY & Pennsylvania, 1820s

**State:** route, flag, `places.js` (four places in Vogel's order with blurbs), `groupBy="place"` wiring and the hub card all exist; the archive has zero rows in `bom_prd`; the spec the code cites was never committed. The page renders a masthead and an empty-state sentence.

**What it needs to be a real collection:** rows in `bom_xtras_history` with `archive = '1820s-ny-pa'`, each with `place` ∈ {`palmyra-manchester`, `colesville-bainbridge`, `harmony`, `fayette`} plus the standard contract above; `money_quote`/`mini_quote` for the card; `proximity`/`attestation` (this is the archive where affidavits vs. late reminiscences matter most, so the Lost Pages facets should be mandatory here); `event_year` for the 1820–1830 event the source describes; `principal` = the person spoken about (usually Joseph), `author` = the affiant/reporter. Sources are the obvious published ones (Howe 1834 affidavits, Tucker, the Knight and Stowell material, the 1826 court record, Lucy Mack Smith, JS-H), largely already excerpted elsewhere in the witnesses archive; a first pass of 20–30 rows is realistic.

**Who authors it:** KC, by the same path the lost-pages rows took (the frontend cannot write; dev is read-only; prod `bom_app` has no DDL but does have INSERT). This is a content task, not an engineering one; an engineer can only prepare a CSV/JSON template matching the contract and a dry-run validator.

**Can it ship thinner now?** Yes, two honest options; pick one:
- *(a) Ship the empty page under the flag as-is* but turn the empty state into a **table of contents**: the four place headings with their blurbs and "no sources yet" per place. This is the Lost Pages `gap` pattern (`groupByOrderedKey` already keeps gap entries alive). Costs ~10 lines; still dark in prod until KC says otherwise. Reasonable only if rows are weeks away.
- *(b) Keep it dark and remove it from `sections.js` ordering until ≥ 1 place has rows*, so dev and prod hubs stop disagreeing on card count. Also delete the overlapping `josephNewYork` placeholder.
- *Not recommended:* seeding the archive by re-tagging witnesses rows with `place`. It would ship a page quickly but would make the same document appear in two archives with two slugs, which the content model (`anchor` + canonical ids work) is trying to get away from.

Flag mechanics stay exactly as they are (`flags.history1820s` → rollout; `HIDE_HISTORY_1820S` → redirect in prod builds; SSR has no 1820s page and must not get one until there are rows, or crawlers index an empty collection).

---

## 6. Phased plan

Each phase is independently shippable, behind nothing new unless stated. Verification uses the existing harness (`scripts/home-audit/tileharness.mjs`; drivers from this pass are in the scratchpad and can be moved to `scripts/home-audit/history-*.mjs`) plus `CI=true npx react-scripts test src/views/History --watchAll=false`.

### Phase 1 — Document view, palette, strings (engineer; ~2–3 days)
- `DocumentPage` body (§4.2 E) used by the popup and `/history/:slug`: crumb from `archive`/`principal`, styled quote, citation block, facsimile when present, external link, facets, previous/next within the archive ordering the reader came from (popup) or the archive's default ordering (standalone).
- Fix the Joseph Smith "In his own words" mislabel (`attributeReporter` in `JosephSmith.js`: do not set `quote_is_witness_voice` for reported statements; use `reporter_label`/prefix attribution instead).
- Palette pass: heatmap tokens → grays + ink ticks (interim, before the strip lands), `.firsthand-badge` → ink on paper with gold rule, Reception buttons off `color="info"`. Add `prefers-reduced-motion` guards to the hub hover and any transition.
- Strings: move every user-facing string in the files listed in §3.9 behind `label()`/`labelOr()` with English fallbacks (the `labelOr` helper already exists in `Home/tiles/_ds`); `sections.js` titles/blurbs become keys.
- Precision-aware date chip: extend `displayDate` to return "Undated" or the raw year instead of "Invalid date"/"1 Jan".
- **Verify:** harness screenshots of `/history/<slug>` desktop+phone+dark; grep for `#1565c0|#0d47a1|color="info"` returns nothing in History; `grep -c 'label(' ` rises; `/history/joseph-smith` shows no badge on Lucy Mack Smith's card; Korean host renders translated titles (manual).
- **SSR consequence:** none; SSR `[slug]/page.tsx` renders its own body. Optional follow-up: have SSR emit the same crumb (it already emits JSON-LD breadcrumb with collection = "History" only).

### Phase 2 — `ArchivePage` unification with the time and editorial lenses (engineer; ~4–5 days)
- Build `ArchivePage` + filter bar + CSS grid + jump bar; migrate Translation, Lost Pages, NY/PA, then Reception (year buttons → jump bar + year chip; keep `/history/reception/:slug` and year deep links; keep the Markdown intro).
- Remove `Identicon` from the card; add voice portrait when the speaker is in the people table.
- Lost Pages: `density: reading`.
- Registry extension in `sections.js`; test asserts `frontend/next/lib/history.ts` `HISTORY_COLLECTIONS` matches the crawlable subset.
- **Verify:** unit tests for group/filter helpers (existing ones move with them); harness: no horizontal overflow at 390, first card above 1,200 px on phone for every archive, filter bar sticky, Back from a document restores filter; dark mode shots.
- **SSR consequence:** none to markup (SSR collection pages are their own simple lists), but if Reception's URL scheme for years changes, `features.yml` `historyCollections` exact paths and any redirects must be checked. Recommendation: do not change URLs.

### Phase 3 — Person lens + `LifeStrip` (engineer, after KC decides on the strip; ~4–5 days)
- Migrate `SingleWitness` and `JosephSmith` onto `ArchivePage` with `lens: person`; people table to `people.js`.
- `LifeStrip` replaces `WitnessLifeHeatmap` per the 2026-07-23 plan (Tasks 6–9), ≥ 44 px year targets on phone, neutral palette, month chips, no legend; keep `witnessSources.js`.
- Witnesses index: keep the portrait groups and testimonies (they are good), add account counts under each portrait and gray out the no-source entries.
- **Verify:** the July audit's a11y checks (live region, keyboard reach to every year, focus return); heatmap-specific tests retired with the component; harness: David Whitmer phone first card < 1,200 px; `/history/witnesses/martin-harris/<slug>` deep link still opens and one Back returns.
- **SSR consequence:** none (`/history/witnesses` SSR page lists accounts, not people).

### Phase 4 — Content contract backfill (KC with a validator from an engineer; ongoing)
- Translation: money quotes + ISO dates (the single biggest visual win in the section and purely content). Null the phantom `id`s.
- Witnesses: remaining 149 money quotes; `place` where known.
- `proximity`/`attestation` backfill across archives (mechanical first pass from `date` vs `event_date`; KC reviews).
- Reception: de-duplicate `author == source`; fix the handful of quotes that are citations.
- NY/PA rows (§5).
- Engineer deliverable: `scripts/history-contract-check.mjs` that reads the GraphQL and prints the fill table from `docs/reference/history.md` so the doc stops going stale, plus a dry-run validator for new rows.
- **Verify:** fill table; hub signal lines; Home sampler now returns translation docs.

### Phase 5 — Cross-archive person pages and place lens (needs KC scope decision)
- Person pages for non-witness voices with ≥ N accounts across archives (Lucy Mack Smith, Emma Smith, Oliver as scribe); the people table gets `archives: []`.
- Place lens for witnesses/1820s with the Map's place data where keys overlap.
- **SSR consequence:** new crawlable URLs → `features.yml` `historyCollections` paths, `lib/history.ts`, sitemap; needs the usual noindex-by-default until verified.

### Decisions for KC (content, scope, ordering)
1. **Strip vs heatmap** (Phase 3): accept the July plan's one-row strip, or keep the month grid and only recolour it? The strip is recommended.
2. **Reception navigation**: jump bar + chips (recommended) or keep the year buttons restyled? URLs stay either way.
3. **Identicon removal**: confirm nothing else depends on the pixel-art identity (it is also used elsewhere in `_Common`; History would just stop importing it).
4. **NY/PA**: option (a) table-of-contents empty state under the flag, or (b) pull from the registry until rows exist; and delete `josephNewYork`? Plus: who writes the rows and roughly when.
5. **Translation money quotes**: 155 rows is a real content job; is it worth doing before Phase 2 (so the page looks right on landing) or after?
6. **Copy**: masthead kicker/lede, section blurbs (the hub spec's open items were never closed), group subtitles on the Witnesses index. These become label keys in Phase 1 and need Korean.
7. **Person pages beyond witnesses** (Phase 5) and whether a person page should merge archives (Joseph's 26 statements + his 10 witnesses-archive rows + translation rows where he is principal).

Everything else above an engineer can do without further direction.

---

## 7. Risks to the crawlable pages

- The hub and five collection pages are server-rendered by `frontend/next/app/history/*` from `lib/history.ts` with their own markup; nothing in Phases 1–3 changes those routes, their metadata or their link graph. Keep it that way: **no URL changes** for `/history`, the five collections, `/history/witnesses/:witness`, `/history/joseph-smith/:source`, `/history/reception/:slug`, `/history/:slug`.
- `features.yml` `historyCollections` is an exact-path allowlist; adding a collection (1820s, people pages) is a deliberate step with its own verification, not a side effect of the registry.
- The SSR collection description computes `from ${years[0]} to ${years[last]}` from `year`; if Phase 1 moves the CRA hub to `event_year`, update `describe()` in `_collection.tsx` to match so the two surfaces agree (small, isolated).
- The SSR document page title is the raw `document` field; Translation rows where `document` == teaser sentence produce long titles. Content fix (Phase 4), not code.
- Service worker: no change to navigation caching is needed; nothing here alters the shell.
- Flags: Phase 2 must keep `HIDE_HISTORY_1820S` → redirect in prod builds and the `isEnabled(s.flag)` filter on the hub, and the `4761bb50` test should keep passing.

---

## Appendix A — Screenshot index (not committed)

`docs/audits/home-discover-audit-2026-10-15/tiles/history-2026-11-28/`
`{desktop,phone}-*-light-{hub,joseph,witnesses,witness-whitmer,translation,reception,lost116,nypa,doc-popup,witness-doc-popup,matters-compare}.png` (full page), `desktop-*-dark-*` (same set), `*-doc-page.png`, `*-whitmer-viewport.png`, `*-translation-viewport.png`, `desktop-*-dark-{hub,harris}-viewport.png`, `phone-*-{witness-popup,reception}-viewport.png`, and `crop-*` top-of-page crops of the tall ones. The dark-mode Translation run returned 0 cards once (transient fetch timing in the harness, not reproduced in light runs); treat the dark Translation full-page shot as unreliable.

## Appendix B — Things I did not change

No code, data or flags were modified. Three one-line defects would be safe to fix now if KC wants them ahead of Phase 1: the Joseph Smith badge mislabel (`JosephSmith.js` `attributeReporter`), the hardcoded "Five collections" lede in `HistoryHub.jsx`, and `displayDate` returning "Invalid date" for free-text dates. I left them so this stays an advice pass.
