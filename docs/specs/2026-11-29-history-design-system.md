# History section: unified design system

**Date:** 2026-11-29
**Status:** spec (research + design). Nothing implemented; no app code touched.
**Scope:** everything under `/history/*` in the CRA app (`frontend/webapp/src/views/History/`), the history document popup/drawer/page it opens (`_Common/PopUp.js`, `_Common/HistoryDrawer.js`, `_Common/entity/HistoryBody.js`, `Entity/EntityPage.js`), and the Next SSR pages that mirror it (`frontend/next/app/history/*`).
**Companion:** `docs/plans/2026-11-28-history-section-design.md` is the *assessment* (what is weak, live data fill rates, the two-template verdict, decisions for KC). This document is the *system*: the inventory with evidence, the duplication counts, the token set, the component contracts and what each one replaces, and a migration order. Where the two overlap, the plan's conclusions are adopted, not repeated.

All paths below are relative to `frontend/webapp/src/` unless they start with `backend/`, `frontend/next/` or `docs/`.

---

## 1. Inventory

### 1.1 Routes (`models/Routes.js:204-240`)

| Path | Component | Params → behaviour | Lens today |
|---|---|---|---|
| `/history` | `HistoryHub.jsx` | — | hub |
| `/history/joseph-smith/:source?` | `JosephSmith.js` | `:source` auto-opens a doc popup (`replaceSlug`) | person |
| `/history/witnesses/:witness?/:source?` | `Witnesses.js` | no `:witness` → index of 19 people in 3 groups; with → `SingleWitness`; `:source` auto-opens | person index / person |
| `/history/translation` | `TranslationSources.jsx` → `HistoryArchiveFeed` | — | time (year → decade when span > 40 yr) |
| `/history/reception/:slug?` | `History.js` | `:slug` is **either** a year (`1835`) **or** a doc slug (opens popup, year inferred from the slug's 4-digit prefix) | time (year buttons) |
| `/history/lost-116-pages` | `LostPages.js` → `HistoryArchiveFeed groupBy="narrative"` | — | editorial (`narratives.js`) |
| `/history/1820s-ny-pa` | `NyPa1820s.js` → `HistoryArchiveFeed groupBy="place"`; `HIDE_HISTORY_1820S` → redirect | — | editorial (`places.js`) |
| `/history/:slug` | `EntityPage type="history"` → `HistoryBody` | direct load / SSR hydration of one document | detail |

SSR twins: `frontend/next/app/history/{page,[slug]/page,joseph-smith,witnesses,translation,reception,lost-116-pages}/page.tsx`, all rendered by `_collection.tsx` as `<h1>` + decade-grouped `<ul>`. No SSR for 1820s (correct while it has no rows).

### 1.2 Files

| File | Lines | Role | Notes |
|---|---|---|---|
| `views/History/History.js` | 174 | Reception page | reactstrap `ButtonGroup` year bar (`:114-137`), Markdown intro, Masonry, own `displayDate` (`:97-100`), own breakpoint table (`:62-67`) |
| `views/History/History.css` | 226 | Reception + legacy popup styles | `.historicaldocs .card` is a **second card container** (`:74-86`); `.teaser`, `.transcript`, `.thumbbox` are popup-era leftovers (`:118-226`) |
| `views/History/HistoryHub.jsx` / `.css` | 190 / 229 | Hub | own local tokens `--ink/--gold/--meta/--line` (`HistoryHub.css:5-10`); hardcoded "Five collections" lede (`HistoryHub.jsx:173`) |
| `views/History/HistoryArchiveFeed.jsx` / `.css` | 313 / 85 | Shared feed (Translation, Lost Pages, NY/PA) | grouping helpers (`:35-123`), `<select>` filter (`:228-242`), own `displayDate` (`:131-141`), two empty states (`:246-253`) |
| `views/History/HistorySourceCard.jsx` / `.css` | 140 / 233 | The source card + `ReliabilityFacets` | `variant="reception"\|"witness"`, `Identicon` (`:77`), blue `.firsthand-badge` (`.css:94-104`) |
| `views/History/Witnesses.js` / `.css` | 481 / 403 | Index + `SingleWitness` + breadcrumb dropdown | people table inline (`:22-48`); third `displayDate` (`:203-211`); **CSS brace bug** (`Witnesses.css:265-280`, see §2.10) |
| `views/History/JosephSmith.js` | 194 | Person page without the witness nav | copies the `SingleWitness` rail markup verbatim (`:121-148` ≈ `Witnesses.js:217-247`); fourth `displayDate` (`:43-53`); `attributeReporter` mislabel (`:33-40`) |
| `views/History/WitnessLifeHeatmap.js` / `.css` | 615 / 537 | Month×year heatmap + legend | its own 37-token palette (`.css:1-76`), GitHub-green ramp + blue/purple/red markers |
| `views/History/witnessSources.js` | 337 | Pure date logic, archive-dispatched | **keep**; the one place that reads dates correctly |
| `views/History/HistoryBreadcrumb.jsx` | 17 | `History › Section` via shared `Breadcrumb` | `Witnesses.js:92-100` builds its own composed crumb with a `Breadcrumb.Dropdown` picker |
| `views/History/sections.js` | 109 | Section registry (title, blurb, path, icon, hero, archive, flag) | English strings inline; `josephNewYork` placeholder overlaps `nyPa1820s` |
| `views/History/narratives.js`, `places.js` | 24 / 17 | Editorial group tables | identical shape `{key,title,blurb?,gap?}`; two files, one concept |
| `views/History/historySignal.js` | 24 | `COUNT · RANGE` hub signal | fine |
| `views/History/docs.js` | **3,493** | 582 `{id,year,date,label}` rows | **no importer anywhere** (`grep` for `History/docs`, `./docs` → 0 hits). Dead. |
| `_Common/PopUp.js:580-637` | | Desktop modal shell for `type:"history"` | Bootstrap `.card.popupwindow.historycard`; meta line = `historyMeta()` |
| `_Common/HistoryDrawer.js` + `Drawer.css:273-350` | 47 | Phone sheet | same body, own head/foot chrome |
| `_Common/entity/HistoryBody.js` | 174 | Document body (title, quote, teaser, citation, transcript, facsimiles) | shared by modal, drawer, `EntityPage`; no crumb/neighbours/voice |
| `_Common/PopUp.css:576-648` | | Popup quote/citation/transcript/fax styles | gold-rule quote #3 (`:608-616`) |
| `Home/tiles/ArchiveDocTile.jsx` + `Home/Sampler.css:1333-1436` | | Home-side twin of the card | gold-rule quote #4, 31 `historyTile*` rules |
| `assets/theme/scss/darkmode/_history.scss` | 64 | Dark overrides for `History.css`/`Witnesses.css` (which have none of their own) | re-keys the blue badge to `#64a5e8` (`:63`) |
| `docs/reference/history.md` | | Field reference + fill rates | accurate; becomes the content-contract acceptance table |

### 1.3 Data shape (`backend/codegen/graphql.ts:311-345`, `HistoricalDocument`)

One GraphQL field, `history(archive | slug | principal)`, one table `bom_xtras_history`. Fields grouped by what the UI does with them:

| Group | Fields | Used by |
|---|---|---|
| identity | `slug`, `archive`, `id`, `seq`, `type`, `tradition` | routing, popup id, facsimile key, tie-break ordering |
| title/body | `document`, `teaser` (HTML: lead `<p>` + `Key Points <ul>`), `transcript`, `citation`, `link` | card title/teaser/citation, popup body; `link` rendered nowhere |
| time | `year`, `date` (`YYYY`/`YYYY-MM`/`YYYY-MM-DD`, free text on translation), `event_year`, `event_date` | date chip, grouping, heatmap placement; `date` corrupt on 76 witness rows → `witnessSources.js` |
| quote | `money_quote`, `mini_quote` (verbatim excerpts, elision-joined), `quote_speaker`, `quote_is_witness_voice`, `quote_contains_witness_speech` | card lead, attribution, firsthand badge, hub sampler, Home tiles |
| people | `principal` (subject), `author` (reporter), `source` (venue; reception only), `witness_label`, `reporter_label` | voice filter, byline; `witness_label` read nowhere |
| editorial axes | `narrative` (lost-pages), `place` (1820s), `proximity` (`contemporaneous`\|`recollection`), `attestation` (`independent`\|`single`), `provenance_chain[]` | group headings, `ReliabilityFacets` (lost-pages only today) |
| facsimile | `id`, `pages`, `aspect` | thumb (`/history/thumbs/<id>`), fax pages (`/history/fax/<id>.<p>.jpg`) |

Fill-rate unevenness per archive is in `docs/reference/history.md` and `docs/plans/2026-11-28-history-section-design.md §1`; the design system below is written to **degrade honestly** when a field is absent rather than to assume it.

---

## 2. Common UX elements and where each is re-implemented

Counts are from `grep` over `views/History/*.css` (five non-heatmap files = `History.css`, `HistoryHub.css`, `HistoryArchiveFeed.css`, `HistorySourceCard.css`, `Witnesses.css`) plus the popup/drawer files named.

### 2.1 Page shell + header

| Where | Markup | Style |
|---|---|---|
| `HistoryHub.jsx:169-176` | `.historyHub-masthead` kicker + `h1.historyHub-title` + lede + gold rule | 1.9rem/800; kicker 0.64rem uppercase `#888` |
| `History.js:165-170` | `h3.title.lg-4.text-center` + `.archive_intro` Markdown | theme `h3`; intro `margin-top:-1.5em; padding: 0 10vw` |
| `HistoryArchiveFeed.jsx:221-223` | `h3.title.lg-4.text-center` + `p.archiveIntro` | `#666`, max-width 46em |
| `Witnesses.js:446` | `h1.title.lg-4.text-center.h3` | h1 dressed as h3 |
| `Witnesses.js:224` | `h1.witness-hero-name` in the rail | **unstyled** — its rule is swallowed by the brace bug (§2.10) |
| `JosephSmith.js` | no page title at all (rail has facts, no name) | — |
| `EntityPage.js` (`/history/:slug`) | `.entity-page-crumb-back` + body `h3` | own back control, not a `Breadcrumb` |

**5 header patterns, 3 heading levels (h1/h3/h3-as-h1), 0 shared component.**

### 2.2 Breadcrumb

Shared `Breadcrumb` exists and is tokenised (`_Common/Breadcrumb/Breadcrumb.css:1-19`, `--bc-*`). History uses it two ways — `HistoryBreadcrumb` shorthand (`items=[...]`) on 5 pages, composed `<Breadcrumb.Link>…<Breadcrumb.Dropdown>` on the single-witness page (`Witnesses.js:92-100`) — and **not at all** in the popup, the drawer, `EntityPage`, or SSR (which prints `❮ All historical sources`, `_collection.tsx:55`). The dropdown's option list has its own hover blue `#F0F4FA` (`Witnesses.css:169`).

### 2.3 Section / group headers

| Where | Element | Size / weight / colour / rule |
|---|---|---|
| `HistoryArchiveFeed.css:30-37` `.archiveYear` | `h4` | 1.1rem / 800 / `#333` / 2px `#e0e0e0` bottom |
| `HistoryArchiveFeed.css:62-67` `.archiveNarrative` | `h4` | 1.05rem / left / letter-spacing .01em |
| `Witnesses.css:355-363` `.witness-decade-label` | `h2` | 0.8rem / 700 / uppercase `#767676` / 1px `#DDD` |
| `Witnesses.css:105-116` index `h4` + `h5` | `h4`+`h5` | bold centred + 1.1rem italic `#999` |
| `HistoryHub.css` | — | hub has no section headers |

**4 group-header styles; heading levels skip** (h3 page title → h4 group; h1 rail → h2 decade). Blurb/gap sub-rows (`.archiveGroupBlurb`, `.archiveNarrativeGap`, `HistoryArchiveFeed.css:68-85`) exist only on the editorial lens.

### 2.4 Cards

Four card containers, each restating border/radius/background/hover:

| Container | File:line | Border | Radius | Bg | Hover |
|---|---|---|---|---|---|
| `.historySourceCard` | `HistorySourceCard.css:169-180` | 1px `rgba(0,0,0,.25)` | 8px | `#EEE` | `#000` border, `#FFF`, `bottom:2px` |
| `.single-witnesses .witness-sources .historycard` | `Witnesses.css:381-393` | same | 8px | `#EEE` | same (duplicate of the above) |
| `.historicaldocs .card` | `History.css:74-86` | **2px** `#0001` | theme | `#EEE` | 2px `#000` |
| `.historyCard` (hub) | `HistoryHub.css:55-72` | 1px `var(--line)` | 8px | `#eee` | same + transition |

Plus Home's `ArchiveDocTile` (`Sampler.css:1333-1436`) and the popup `.card.popupwindow.historycard`. Internal card bands: header `rgba(0,0,0,.07)` (`HistorySourceCard.css:54-59`), support row same (`:134-142`); hub uses `--line` instead. Card paddings used: `0.6rem 0.7rem 0.3rem`, `0.9rem 0.95rem 0.75rem`, `0.6rem 0.95rem 0.5rem`, `0.6rem 0.7rem`, `14px 16px`, `.25em`, `1ex` — **7 distinct paddings**.

Person tiles (portrait + name) are a fifth card family: index `.witness` 11rem circle (`Witnesses.css:44-56`), eight/other 7rem (`:62-71`), rail portrait 3:4→1:1 12px radius (`:209-217`), phone rail 88px (`:294`), dropdown avatar 22px (`:157-165`), hub mosaic `.wCell` (`HistoryHub.css:129-150`), card identicon 34px — **6 portrait sizes, 3 shapes**.

### 2.5 Quote block (the unit of the section)

| Where | Selector | Face / size | Rule |
|---|---|---|---|
| card lead | `HistorySourceCard.css:7-17` `.historyLead` | Scripture 1.05rem/1.12 `#2b2b2b` (text `#666`, highlight `#000`) | 3px gold left, 1px `#ddd` bottom |
| popup/drawer | `PopUp.css:608-616` `.historyPopupQuote` | inherit 1.02rem/1.3 `#333` | 3px gold left |
| hub sampler | `HistoryHub.css:187-196` `.historyCard-quote` | 0.85rem/1.32 `#333` | 3px gold left |
| Home tile | `Sampler.css:1401-1436` `.historyTileQuote` | own | gold wash bg |

**4 quote blocks, 3 type sizes, 2 colour treatments of the same `mini_quote` highlight.** Attribution footer also ×4 (`money_quote_attribution`, `historyPopupQuoteBy`, `historyCard-quoteBy`, `historyTileQuoteBy`), with `— Speaker` vs `Speaker:` logic duplicated in `HistorySourceCard.jsx:85-107`, `HistoryBody.js:134-146`, `ArchiveDocTile.jsx:141-153`.

### 2.6 Chips and badges

| Chip | Where | Size / colour / radius |
|---|---|---|
| date chip | `HistorySourceCard.css:69-80` `.dateChip` | 0.66rem/700 `#555` on `rgba(0,0,0,.06)`, 4px |
| firsthand badge | `HistorySourceCard.css:94-104` | 0.68rem uppercase **`#0d47a1` on `rgba(13,71,161,.1)`**, 4px; dark `#64a5e8` (`_history.scss:58`) |
| facet chips | `HistorySourceCard.css:194-233` `.facetChip` | 0.72rem, 1px `rgba(128,128,128,.35)`, **0.75rem** radius; `is-contemporaneous` border **`rgba(40,120,190,.5)`** (blue) |
| hub signal | `HistoryHub.css:167-174` `.historyCard-sig` | 0.72rem/700 `#555` |
| "Coming Soon" | `HistoryHub.css:87-95` `.historyCard-badge` | 0.62rem uppercase `#888` |
| witness age | `Witnesses.css:31-41` `.witness-age` | 0.6rem `#00000099` on `#00000011`, **1ex** radius |
| active filter chip (witness) | `Witnesses.css:315-340` `.witness-filter-chip` (a `div` with 2 buttons) | 0.85rem `#F4F4F4`/`#DDD`, **2em** radius |
| active filter chip (JS) | `JosephSmith.js:156-163` same class **as a `button`** | same CSS, different element and content (`1838-04 ✕`) |

**8 chip styles, 5 radii, 5 font sizes; 2 of them blue** (house rule: no blue; gold `#c9a24b` is the accent).

### 2.7 Selectors, filters, sort, group-by

| Page | Control | State lives in | Count shown | Clear |
|---|---|---|---|---|
| Reception | 17 reactstrap `Button color="info" outline btn-round` (`History.js:114-137`); `$info-color` is `#999` in this theme (`paper-dashboard/_variables.scss:76`) so it is grey, not blue, but it is Bootstrap chrome nothing else in History uses | URL path `/history/reception/<year>` | tooltip quote per year | — |
| Translation / Lost Pages / NY-PA | native `<select>` "Voice"/"Narrative"/"Place" (`HistoryArchiveFeed.jsx:228-242`) | component state only | `(n)` per option | "Show all" only in the empty state |
| Witness / JS | heatmap cell click → month filter (`WitnessLifeHeatmap`), chip to widen/clear | component state only | in chip | chip button |
| Witnesses index | none (3 fixed groups) | — | — | — |
| Hub | none | — | signal | — |

**4 different control types for one job ("narrow this archive"), state in 3 different places, no filter is shareable except Reception's year.** Group-by is fixed per page (`groupBy` prop) and never user-selectable; sort is always chronological-asc except `SingleWitness` (`byCompositionDesc`, newest first) — the person pages sort the opposite way from every other page.

### 2.8 Lists vs grids

`react-masonry-css` imported in 4 files with 2 breakpoint tables: `{4,1600:3,1200:2,700:1}` ×3 (`HistoryArchiveFeed.jsx:16`, `Witnesses.js:19`, `JosephSmith.js:18`) vs `{4,1400:3,1100:2,800:1}` (`History.js:62-67`). Column gutter set 3 ways: `History.css:89-92` (1em), `Witnesses.css:367-373` (1rem), global `Main.css:205-218`. Hub uses CSS grid 2→1 at 700. Witness index uses flex (three) + CSS grid 8/4/2 (`Witnesses.css:1-25`). Media queries at **600, 700, 900, 1100, 1200, 1400, 1600** px. Masonry puts 4 columns beside the 280px rail at ≥1600 and leaves 3 empty columns on Lost Pages (one card per narrative).

### 2.9 Empty / loading states

| Where | Markup |
|---|---|
| `History.js:112` | `<Spinner top="60vh">` (mobile) / default |
| `HistoryArchiveFeed.jsx:225` | `<Spinner top="50vh"/"40vh">` |
| `HistoryArchiveFeed.jsx:246` | `.archiveEmpty` "This collection is still being assembled. Check back soon." |
| `HistoryArchiveFeed.jsx:248-253` | `.archiveEmpty` "No accounts for this voice." + `.archiveClear` underline button |
| `Witnesses.js:256` | `.witness-life-heatmap-skeleton` 295px shimmer |
| `Witnesses.js:312-324` | `.witness-sources-loading` text; `.witness-sources-empty` ×2 (`btn btn-link` clear) |
| `JosephSmith.js:165-171` | same classes, different copy, no clear button |
| `Witnesses.js:434` | "Witness not found." + `btn btn-primary` Back |

**8 empty/loading markups, 3 clear-button styles (`.archiveClear`, `.witness-filter-chip button`, `.btn-link`).** None is a component.

### 2.10 Typography, spacing, colour, radius, dark mode — counted

| Dimension | Evidence (5 non-heatmap CSS files unless noted) |
|---|---|
| hex colours | **118 occurrences, 39 distinct**; ≈29 of them are greys (`#000 #222 #2b2b2b #333 #444 #555 #666 #767676 #777 #888 #8a8a8a #999 #9a9a9a #aaa #bbb #ccc #ddd #e0e0e0 #e4e4e4 #e6e6e6 #e8e8e8 #ececec #ededed #eee #efefef #f0f0f0 #f3f3f3 #f4f4f4 #fff`) + 8-digit `#000A/#0008/#0001/#000000AA/#00000099/#00000011` |
| heatmap | 73 hex, 60 distinct, in its own `--hm-*` system (`WitnessLifeHeatmap.css:1-76`): GitHub greens, `#1565c0/#0d47a1` blue, `#7b1fa2` purple, `#c62828` red, `#c75200` orange |
| off-palette blues | `HistorySourceCard.css:101-102` (`#0d47a1`), `:227` (`rgba(40,120,190,.5)`), `Witnesses.css:169` (`#F0F4FA`), heatmap `--hm-event*` ×4, `_history.scss:58` (`#64a5e8`). `Breadcrumb.css:6` `--bc-link-hover:#323b4d` is a slate, borderline |
| `font-size` | 22 distinct values (`0.6 0.62 0.64 0.66 0.68 0.7 0.72 0.78 0.8 0.82em 0.85 0.9 0.92 0.95 1 1.05 1.1 1.32 1.35 1.9rem`, `smaller`, `large`) |
| `font-family` | declared 11× in 4 spellings (`"Roboto","Roboto Condensed"` ×8; `"Scripture",serif`; `"Scripture",Georgia,serif`; `"Roboto Condensed"`) |
| `border-radius` | 11 distinct (`2px 4px 8px 12px 50% 0.4em 0.75rem 1ex 1em 1rem 2em`) |
| gold rule | `border-left:3px solid #c9a24b` ×3 + hero `border-right` ×1; gold defined as literal twice and as `--gold` once |
| tokens | `var(--…)`: hub 13 (its **own** `--ink/--gold/--meta/--line`), heatmap 77 (own), the other three files **0**. Global semantic tokens (`--surface-*`, `--text-*`, `--border` from `darkmode/_tokens.scss`) are used by History only inside `_history.scss` |
| dark mode | 3 mechanisms: inline `html[data-theme="dark"]` rules (`HistoryHub.css` ×10, `HistorySourceCard.css` ×6, `HistoryArchiveFeed.css` ×2, heatmap token block), the SCSS override file for `History.css`/`Witnesses.css` (which contain **0** dark rules), and the hub's remapped local vars |
| motion | 1 `transition` (hub hover); 0 `prefers-reduced-motion` |
| strings | `label()/labelOr()` 20 calls across 7 files; ≥33 hardcoded English strings by a rough grep (plan: ~40); `WitnessLifeHeatmap.js` and `HistorySourceCard.jsx` use `label()` 0 times |
| date formatting | `displayDate` implemented **4×** (`History.js:97`, `HistoryArchiveFeed.jsx:131`, `Witnesses.js:203`, `JosephSmith.js:43`) + `entity/displayDate.js` + `formatComposition` (`Witnesses.js:126`); only the last reads dates safely |
| popup open | `setPopUp({type:"history"…})` **5×** with 4 different `underSlug` derivations (`History.js:78-86,144-150`, `HistoryArchiveFeed.jsx:198-205`, `Witnesses.js:168-178`, `JosephSmith.js:85-95`) |
| CSS defect | `Witnesses.css:265-280`: the `dd` rule's closing brace is missing, so `.witness-hero-name` is parsed as a **nested** rule (`… dd .single-witnesses .witness-hero-name`, matches nothing). The single-witness `h1` renders in the theme's default h1 size inside a 280px rail |
| dead code | `docs.js` (3,493 lines) has no importer; `History.css:132-226` (`.teaser/.thumbbox/.transcript`) styles markup that no longer exists except `.teaser` in the popup |

---

## 3. Information architecture as built

```
/history (hub: 6 live cards + 1 placeholder, signal line, random sampler)
 ├─ /joseph-smith[/:source]            person   rail(portrait+facts) › heatmap › flat list (26)
 ├─ /witnesses                          index    3 groups × portrait tiles (19 people)
 │   └─ /witnesses/:witness[/:source]   person   crumb picker › rail › heatmap › decade groups (newest first)
 ├─ /translation                        time     Voice <select> › year|decade groups (155)
 ├─ /reception[/:year|:slug]            time     year buttons (1829…1844+) › one year's cards (580)
 ├─ /lost-116-pages                     editorial Narrative <select> › 10 narratives (+gap text) (24)
 ├─ /1820s-ny-pa  [flag]                editorial Place <select> › 4 places (0 rows)
 └─ /:slug                              detail   EntityPage › HistoryBody (also popup / drawer)
```

| Level | What the reader can select | Where the selection lives | Shareable? |
|---|---|---|---|
| hub | a collection | — | — |
| collection (time) | year (reception) · voice (translation) | URL path (reception) · memory (others) | reception only |
| collection (editorial) | narrative / place | memory | no |
| collection (person) | which person (witness picker) · month (heatmap) | URL path (person) · memory (month) | person only |
| source card | open | popup over page; URL becomes `/history/<slug>` via `underSlug` | yes |
| document | close · (comments) | — | — |

**Cross-links that exist:** card → document (all pages); Home tile → document or person+`:source`; hub → collection; witness picker ↔ witness. **Cross-links that do not exist:** document → its collection (no crumb), document → its voice/person, document → previous/next, witness ↔ the same person's rows in other archives (`principal` "Joseph Smith, Jr." appears in witnesses, translation and joseph-smith-statements with three different UIs), place ↔ `/map` place, source ↔ scripture (`transcript` HTML is rendered raw; `scriptureLinkReplacer` is not applied), facet → filter (facet chips are static).

**Inconsistencies:** sort direction flips on person pages; SSR groups Lost Pages by decade while CRA groups by narrative (`_collection.tsx:36-42`); the hub signal and SSR description use recording `year`, so Joseph Smith reads "1830–1892"; `HISTORY_COLLECTIONS` (`frontend/next/lib/history.ts:69-82`) lists 5 collections and `unit:"accounts"` where `sections.js` says `"witnesses"`; `/history/reception/:slug` overloads one param with two meanings.

---

## 4. The design system

### 4.1 Principles (adopted from the 11-28 plan, restated as rules the components must obey)

1. The unit is the attributed source; every page is an arrangement of sources by one **lens**: `time | person | editorial`.
2. One token file, one card, one quote block, one chip family, one filter bar, one grid, one empty state, one document view. Variants are props, not files.
3. House palette: ink on paper, greys for secondary UI, gold `#c9a24b` as the only accent. **No blue anywhere in History** (links are black, no underline).
4. Degrade honestly: missing field → omit the element or say "undated"/"no month known"; never render "Invalid date", a placeholder image or a dangling separator.
5. Every string through `label()`/`labelOr()` (`Home/tiles/_ds/labelOr.js`) with English fallback.
6. Existing URLs are frozen (crawlable, linked from Home and SSR). New state goes in query params.

### 4.2 Tokens — `views/History/history-tokens.css` (new, scoped on `.hx`)

Alias the **global** semantic tokens from `assets/theme/scss/darkmode/_tokens.scss` so History gets dark mode for free and stops carrying three dark-mode mechanisms. Values shown are the light resolution; dark comes from the global file.

| Token | Value (light) | Replaces |
|---|---|---|
| `--hx-paper` | `var(--surface-2)` `#f0f0f0` | card bg `#EEE` ×4, hub `#eee`, `#f3f3f3`, `#f4f4f4` |
| `--hx-paper-raised` | `var(--surface-0)` `#fff` | card hover `#FFF`, select bg |
| `--hx-band` | `rgba(0,0,0,.06)` / dark `rgba(255,255,255,.06)` | card header/support bands `rgba(0,0,0,.07)`, chip bg `.06`, `#00000011` |
| `--hx-ink` | `var(--text-primary)` | `#000 #222 #2b2b2b #212529` |
| `--hx-ink-2` | `var(--text-secondary)` `#444` | `#333 #444 #555` |
| `--hx-ink-3` | `var(--text-muted)` `#777` | `#666 #767676 #777 #888 #8a8a8a` |
| `--hx-ink-4` | `var(--text-faint)` `#999` | `#999 #9a9a9a #aaa` |
| `--hx-line` | `var(--border)` `#ddd` | `#ddd #e0e0e0 #e4e4e4 #e6e6e6 #ccc` |
| `--hx-line-strong` | `rgba(0,0,0,.25)` / dark `var(--border-strong)` | card border ×4, `--line` |
| `--hx-gold` | `#c9a24b` | literal ×3, `--gold` |
| `--hx-gold-wash` | `rgba(201,162,75,.08)` / dark `.14` | Home `--tile-gold-wash` (reuse the value) |
| `--hx-quote-face` | `"Scripture", Georgia, serif` | 2 spellings |
| `--hx-ui-face` | `"Roboto", "Roboto Condensed", sans-serif` | 8 declarations |
| `--hx-fs-xs / sm / base / md / lg / xl / 2xl` | `.68 / .75 / .875 / 1 / 1.125 / 1.375 / 1.875rem` | 22 values → 7. Chips/kickers `xs`; meta/citation `sm`; card body/teaser `base`; quote & prose `md` (quote face at `1.05rem` is `md` in Scripture's metrics—keep as `--hx-fs-quote: 1.05rem`); group heading `lg`; page/rail title `xl`; hub masthead `2xl` |
| `--hx-lh-tight / text / prose` | `1.15 / 1.3 / 1.5` | `1.06 1.12 1.15 1.25 1.3 1.32 1.34 1.4 1.5 1.6` |
| `--hx-sp-1…7` | `4 8 12 16 24 32 48px` | 7 card paddings, `1ex/1em/0.6rem/0.7rem/0.95rem…` |
| `--hx-r-sm / md / pill` | `4px / 8px / 999px` | 11 radii → 3 (portraits keep `50%`) |
| `--hx-shadow-pop` | `0 8px 24px rgba(0,0,0,.14)` (= `Breadcrumb.css:94`) | the only elevation; cards stay flat (border, not shadow) |
| `--hx-motion` | `120ms ease`; `0ms` under `prefers-reduced-motion` | hub transition; adds the missing guard |
| breakpoints (documented, not vars) | `700` phone · `900` rail collapses · `1200` · `1600` | 7 query widths → 4; `History.js` table retired |

Density ramp for the life strip (replaces the heatmap's 37 colours): `--hx-dens-0…4` = `--hx-paper`, `#d9d9d9`, `#b5b5b5`, `#8a8a8a`, `#555` (dark: `#2a2a2a #3a3a3a #555 #7a7a7a #aaa`); event tick `--hx-ink`; death tick `--hx-ink` hollow; excommunication hollow `--hx-ink-3`; **selected `--hx-gold`**. Four greys + ink + gold; no legend needed beyond an inline 5-swatch key.

### 4.3 Component inventory

Each row: contract → what it replaces (file:line). All live in `views/History/ds/` and import `history-tokens.css` once.

| Component | Props / variants | Replaces |
|---|---|---|
| **`HistoryPage`** (shell) | `{ sectionKey, subject?, title, lede?, intro?(markdown), count?, children }` renders `.container > #page.hx` + `Breadcrumb` + `PageHeader` | the 6 copy-pasted `<div className="container" style={{display:'block'}}><div id="page">` shells (`History.js:163`, `HistoryArchiveFeed.jsx:218`, `Witnesses.js:213,441`, `JosephSmith.js:114`, `HistoryHub.jsx:165`) |
| **`PageHeader`** | `{ kicker?, title, lede?, count?, align:'center'\|'left' }`; one `h1` at `--hx-fs-xl` (hub `2xl` + gold rule) | §2.1's five header patterns; fixes the `h1`-as-`h3` and the swallowed `.witness-hero-name` |
| **`HistoryBreadcrumb`** (extend) | `{ sectionKey, subject?: {label, picker?: ReactNode} }` → `History › Section [› Subject ▾]`; also used by `DocumentView` | `WitnessBreadcrumbs` (`Witnesses.js:92-100`); adds the missing crumb to popup/drawer/`EntityPage` |
| **`SectionHeader`** | `{ heading, subtitle?, blurb?, gap?, count?, level: 2\|3, variant:'time'\|'editorial'\|'group' }`; `time` = small caps rule (`--hx-fs-sm` uppercase `--hx-ink-3`, 1px `--hx-line`), `editorial` = prose heading `--hx-fs-lg`, `group` = centred title + italic subtitle | `.archiveYear`, `.archiveNarrative`, `.archiveGroupBlurb`, `.archiveNarrativeGap` (`HistoryArchiveFeed.css:30-85`), `.witness-decade-label` (`Witnesses.css:355-363`), index `h4+h5` (`Witnesses.css:105-116`). Heading levels become correct (h1 page → h2 group) |
| **`Quote`** | `{ money, mini, speaker?, firsthand?, size:'card'\|'detail'\|'sampler' }`; attribution rule in one place: `— Speaker` when `firsthand`, `Speaker:` prefix otherwise, bare when no speaker; firsthand badge only when `firsthand && speaker === subject` | `.historyLead` (`HistorySourceCard.css:7-47`), `.historyPopupQuote` (`PopUp.css:608-628`), `.historyCard-quote` (`HistoryHub.css:187-204`), `.historyTileQuote` (`Sampler.css:1401-1436`); the three attribution forks (`HistorySourceCard.jsx:85-107`, `HistoryBody.js:134-146`, `ArchiveDocTile.jsx:141-153`); fixes the Joseph Smith "In his own words" mislabel at the source (`JosephSmith.js:33-40` goes away) |
| **`Chip`** | `{ kind:'date'\|'facet'\|'firsthand'\|'signal'\|'status'\|'count'\|'filter', tone:'neutral'\|'gold', onRemove?, children }`; one size `--hx-fs-xs`, radius `sm` (`pill` for `filter`); `firsthand` = ink on paper with a 2px gold left rule | the 8 chip styles in §2.6, incl. both blues |
| **`DateChip`** (uses `Chip`) | `{ doc }` → precision-aware text via **one** `formatDocDate(doc)` built on `witnessSources.compositionDate` (archive-dispatched), returning `1870` / `May 1870` / `26 Jun 1829` / `c. 1838–39` / `Undated`; optional `recalling 1829` suffix from `event_year` | the 4 `displayDate` copies + `formatComposition` + `entity/displayDate.js`; "Invalid date" and "1 Jan 1828" disappear |
| **`Facets`** | `{ doc, chain:boolean }` (chips always; `provenance_chain` only in detail) | `ReliabilityFacets` (`HistorySourceCard.jsx:16-54`) — kept, re-skinned, enabled on every archive |
| **`SourceCard`** (`HistorySourceCard` v2) | `{ doc, subject?, onOpen, density:'dense'\|'reading' }`; venue shown when `doc.source`, byline when `reporter_label\|\|author`, voice portrait when `principal` resolves in `people.js`, else no avatar (Identicon retired); footer = title + `<cite>` | `variant="reception"\|"witness"` fork, `Identicon` (`:77`), the 4 card containers in §2.4 (`History.css:74-86` and `Witnesses.css:381-393` deleted outright) |
| **`PersonTile`** | `{ person, size:'lg'\|'md'\|'sm', meta?: 'age'\|'count', current?, to }`; `lg` 11rem circle (index three), `md` 7rem (eight/other), `sm` 22px row (picker); 3px ink ring, gold ring when `current` | `.witness`/`.witness-image`/`.witness-age` (`Witnesses.css:27-76`), `.witness-option`/`.witness-avatar` (`:118-176`), hub `.wCell` keeps its own mosaic |
| **`SubjectRail`** | `{ person, facts:[{dt,dd}], bio?, children }` sticky at ≥900, row layout below; portrait 1:1 `--hx-r-md` | the duplicated rail markup (`Witnesses.js:217-247` ≈ `JosephSmith.js:121-148`) and `Witnesses.css:189-298` |
| **`FilterBar`** | `{ dimensions:[{key,label,options:[{value,label,count}]}], active:{[key]:value}, onChange, total, sticky }` renders chips with counts per dimension, active filters as removable `Chip kind="filter"`, `N sources · Clear`; state mirrored to `?voice=&year=&narrative=&place=&month=` via `useSearchParams` | native `<select>` (`HistoryArchiveFeed.jsx:228-242`), reactstrap `ButtonGroup` (`History.js:114-137`), `.witness-filter-chip` ×2 markups (`Witnesses.js:292-309`, `JosephSmith.js:156-163`), heatmap-as-filter |
| **`SegmentedControl`** | `{ options, value, onChange, size:'sm' }` ink/paper, gold underline on active; used inside `FilterBar` for small enums (`All · Firsthand · Reported`, `Contemporaneous · Recollection`) and for the Reception year ticks on phone | reactstrap `btn-round color="info"` |
| **`JumpBar`** | `{ groups:[{key,label,count}], activeKey, onJump }` horizontal year/decade ticks that scroll-to a `SectionHeader`; sticky with `FilterBar` on phone | Reception's 17-button bar as *navigation* (the buttons also *filtered*; `JumpBar` + `?year=` keeps the deep link `/history/reception/1835` working as a redirect to `?year=1835`), the heatmap's "click to filter" |
| **`CardGrid`** | `{ density:'dense'\|'reading'\|'list' }` CSS grid: `dense` 3/2/1 (≥1200/≥700/<700), `reading` 2/1 (≥900/<900), `list` 1; `gap: var(--hx-sp-4)` | 4 `react-masonry-css` instances, 2 breakpoint tables, 3 gutter overrides (`History.css:89-92`, `Witnesses.css:367-373`, `Main.css:205-218` for History's use) |
| **`EmptyState`** | `{ kind:'loading'\|'empty'\|'filtered'\|'notFound', message, action?: {label,onClick} }`; `loading` = skeleton cards sized to `CardGrid` density, never a spinner at `60vh` | the 8 markups in §2.9 |
| **`HubCard`** (keep) | existing `Card`/`PlaceholderCard`; re-point its local `--ink/--gold/--meta/--line` at `--hx-*`; hero `placeholder` variant becomes typographic (date range in Scripture on paper) | `HistoryHub.css:5-10` local tokens; icon-placeholder heroes on 3 of 7 cards |
| **`LifeStrip`** | `{ person, sources, selected, onSelect }` one row of year columns (≥12px desktop, ≥8px phone, 44px tap via padding), density `--hx-dens-*`, on-axis ticks for event/death/excommunication, "after death" short row, click year → month chips; inline key, no legend, no hover panel; ARIA listbox | `WitnessLifeHeatmap.js/.css` (1,152 lines, 37 tokens). Pure logic stays in `witnessSources.js`. Decision pending with KC (plan §6 decision 1) |
| **`DocumentView`** | `{ doc, context?: {archive, ordering:[slug], subject?} }` = crumb (`History › Collection [› Voice]`), `DateChip` (+`recalling`), voice (portrait+name → person page), venue, title, `Quote size="detail"`, facsimile strip (`id`+`pages`), teaser, transcript (through `scriptureLinkReplacer`), `<cite>` block, `Facets chain`, "View at source" (`link`), **neighbours** prev/next + "More from <voice>" / "More in <year>"; rendered inside the modal, the drawer and `EntityPage` | `HistoryBody.js` + `PopUp.css:576-648` + `Drawer.css:273-350` + `History.css:132-226` (`.teaser/.transcript/.thumbbox`) |
| **`openHistoryDoc(appController, doc, {underSlug, replaceSlug})`** (helper) | one call site for `setPopUp({type:"history"})` with `underSlug` derived from `sections.js` + subject | the 5 copies in §2.10 |

### 4.4 Registry — `sections.js` becomes the archive contract

Extend each entry (keep the file, keep `HISTORY_SECTIONS` order):

```
{ key, archive, path, flag?, status,
  titleKey, blurbKey, unit,                 // label keys; English fallback inline
  lens: 'time'|'person'|'editorial',
  density: 'dense'|'reading'|'list',
  groups: 'year'|'decade'|'auto'|<table>,   // narratives.js / places.js tables plug in here
  filters: ['voice','proximity','firsthand','place','narrative'],
  subjects?: peopleTable,                   // person lens: moved out of Witnesses.js:22-48 into people.js
  hero }
```

`narratives.js` and `places.js` keep their data but share one `EditorialTable` shape (they already do); `people.js` is new and also feeds `PersonTile`, `SubjectRail`, the voice portrait on `SourceCard` and the voice link in `DocumentView`. A test asserts `frontend/next/lib/history.ts HISTORY_COLLECTIONS` ⊆ registry (path, archive, title, unit) so SSR and CRA stop drifting (`unit` already differs).

### 4.5 Target IA

```
Hub ─▶ Collection (lens fixed by registry) ─▶ [Subject] ─▶ Group ─▶ Source ─▶ Document
                                   ▲                                          │
                                   └──── crumb · voice link · year/voice "more" · prev/next ─┘
```

| Level | Template | Selectors | URL |
|---|---|---|---|
| hub | `HistoryHub` | — | `/history` |
| collection · time | `ArchivePage` (`HistoryPage` + `FilterBar` + `JumpBar` + groups × `CardGrid dense`) | voice, firsthand, proximity; jump by year/decade | `/history/reception`, `/history/translation` + `?voice=&year=&facet=`; `/history/reception/1835` → `?year=1835` (301 in CRA, SSR untouched) |
| collection · editorial | `ArchivePage` (`CardGrid reading`, `SectionHeader editorial` with blurb/gap) | narrative / place, proximity | `/history/lost-116-pages`, `/history/1820s-ny-pa` + `?narrative=` / `?place=` |
| collection · person index | `HistoryPage` + 3 `SectionHeader group` × `PersonTile lg/md` + testimonies | — | `/history/witnesses` |
| collection · person | `ArchivePage` with `SubjectRail` (+`LifeStrip`) and `CardGrid reading`, sorted **ascending like every other page** (newest-first was an accident of the witnesses build; if KC wants newest-first for people, it becomes a registry `sort` field, not a per-page fork) | month/year (strip), firsthand, voice-of-reporter | `/history/witnesses/:witness`, `/history/joseph-smith` + `?month=1838-04` |
| document | `DocumentView` in modal (desktop) / drawer (phone) / `EntityPage` (direct) | prev/next, voice, year, collection | `/history/:slug` (unchanged); `:source` deep links unchanged |

Cross-links the system adds: document → collection (crumb), document → person page when `principal` ∈ `people.js`, document → `?voice=`/`?year=` filtered collection, facet chip → `?facet=` filter, transcript scripture refs → `/read` via `scriptureLinkReplacer`, `place` → `/map` when the key overlaps the map's place slugs (Phase 5).

---

## 5. Migration plan (ordered by value ÷ risk)

Verification for every phase: `CI=true npx react-scripts test src/views/History --watchAll=false` (11 test files exist and must keep passing or move with their helpers), harness screenshots desktop 1440 / phone 390 / light / dark via `scripts/home-audit/tileharness.mjs`, and the grep gates listed. No URL changes in any phase.

| Phase | Scope | Value | Risk | Gate |
|---|---|---|---|---|
| **0 · Hygiene** (hours) | Delete `docs.js`; fix `Witnesses.css:265-280` brace; replace the 5 blues with `--hx-ink`/`--hx-gold`; unify `breakpointColumnsObj` and `displayDate` into one module each; `prefers-reduced-motion` on the hub transition; `attributeReporter` stops forcing `quote_is_witness_voice` | medium (visible fixes, -3.5k dead lines) | none | `grep -E '0d47a1\|1565c0\|64a5e8\|F0F4FA\|40, 120, 190' views/History assets/theme/scss/darkmode/_history.scss` → 0; one `breakpointColumnsObj`; Lucy Mack Smith's card on `/history/joseph-smith` shows no badge |
| **1 · Tokens + primitives** (2–3 days) | `history-tokens.css`; `Chip`, `DateChip`, `Quote`, `SectionHeader`, `EmptyState`, `PageHeader`; swap them into the existing pages **without layout change**; `people.js` extracted; strings → `labelOr` | high (every later phase builds on it; dark mode collapses to one mechanism) | low (pure re-skin, same DOM order) | distinct hex in `views/History/*.css` excluding the token file ≤ 5; `font-size` values ≤ 8; `label(`/`labelOr(` count ≥ 60; `_history.scss` shrinks to portrait/skeleton rules only |
| **2 · DocumentView** (2–3 days) | Replace `HistoryBody` in modal, drawer and `EntityPage`; crumb, voice, facsimiles, cite, link, facets, neighbours via `context`; `openHistoryDoc` helper | **highest** (the landing screen for Home tiles and crawler visitors is a dead end today) | low — SSR `[slug]/page.tsx` renders its own body; only `EntityPage` hydration changes | `/history/<slug>` shows `History › Collection` crumb, prev/next, voice link; one `setPopUp({type:"history"` call site |
| **3 · ArchivePage for time + editorial lenses** (4–5 days) | `FilterBar` + `JumpBar` + `CardGrid`; migrate Translation, Lost Pages, NY/PA, then Reception; Masonry removed; filters in query params; Identicon out, voice portraits in | high (one template for 4 pages; Lost Pages gets its reading column; filters shareable) | medium — Reception year URL becomes a redirect; `features.yml historyCollections` paths must stay exact | 0 `react-masonry-css` imports in History; phone first card < 1,200px on every archive; Back restores filter; `/history/reception/1835` still lands on 1835 |
| **4 · Person lens** (4–5 days, after KC's strip decision) | `SubjectRail`; `SingleWitness` + `JosephSmith` onto `ArchivePage lens=person`; `LifeStrip` replaces the heatmap (or, if KC keeps the grid, re-token it to `--hx-dens-*` only); witness index gets counts under portraits | high (-1,150 lines, removes the last off-palette system, fixes 9px tap targets) | medium-high — the heatmap has 758 test lines and a11y work worth preserving in spirit | July audit's a11y checks pass on the strip; `:source` deep link + one Back still works; David Whitmer phone first card < 1,200px |
| **5 · Hub + SSR parity + cross-archive** (ongoing) | Hub lede from live count; typographic placeholder hero; registry ⊆ `HISTORY_COLLECTIONS` test; SSR `_collection.tsx` groups by the registry's `groups` (narrative for Lost Pages) and uses `event_year` in `describe()`; person pages across archives; place → map links | medium | SSR changes need the usual crawl verification; new URLs need `features.yml` + sitemap | SSR and CRA describe the same ranges; no new URL without the allowlist |

Content work that the system exposes but cannot fix (owner: KC, tooling: a `scripts/history-contract-check.mjs` fill-table printer): translation money quotes + ISO dates, witnesses' remaining quotes, `proximity`/`attestation` backfill, reception `author == source` duplicates, NY/PA rows. See plan §4.3 and §5.

---

## 6. Open decisions

Carried from the 11-28 plan (its §6 list of seven stands); new ones raised by this spec:

1. **Sort direction on person pages** — adopt ascending everywhere (recommended) or add a registry `sort` field.
2. **Reception year URL** — keep `/history/reception/:year` as the canonical filter URL (redirect `?year=` to it) or the reverse. Either is fine; pick one before Phase 3.
3. **Identicon** — confirm removal (nothing else in History needs it; `_Common/Identicon.js` stays for other users).
4. **`josephNewYork` placeholder** — delete (overlaps `nyPa1820s`) or keep as the one "coming soon" card.
5. **Token scope** — `.hx` scoped file in `views/History/` (recommended; zero blast radius) vs. promoting `--hx-*` into `_tokens.scss` as app-wide `--card-*`/`--chip-*` tokens once Matters/People want the same primitives.

---

## 7. Implementation status (2026-11-29)

Decided by KC 2026-11-29: keep the heatmap (no LifeStrip). KC confirmed 2026-11-29: Reception year URL stays `/history/reception/:year`; the `josephNewYork` placeholder is deleted (done). Other defaults adopted at the spec's recommendations: Identicon removed; token scope `.hx`; person-page sort unchanged; Reception year URL stays canonical (`/history/reception/:year`, rendered by `FilterBar required`).

Built in `views/History/ds/`: `Quote`, `DocumentContext`, `CardGrid`, `SectionHeader`, `JumpBar`, `Chip`, `EmptyState`, `PageHeader`, `FilterBar` (chips with counts, removable active-filter chip, query-param state in the archive feed: `?narrative= / ?place= / ?voice=`), `CardSkeleton`, `formatDate`; plus `history-tokens.css`.

| Phase | State |
|---|---|
| 0 Hygiene | Done except deleting `docs.js` (3,493 lines, no importer) and `attributeReporter`. |
| 1 Tokens + primitives | Done: `Quote` (card + detail share one attribution rule) and `people.js` extracted; all primitives built and adopted. |
| 3 ArchivePage | Archive feed (Lost Pages, Translation, NY/PA), Reception, Joseph Smith and per-witness pages on `CardGrid`/`PageHeader`/`FilterBar`/`CardSkeleton`; hub re-pointed at `--hx-*` tokens. No `react-masonry-css` left in `views/History`. Witnesses and Joseph Smith keep their own headers/rails (Phase 4). |
| 2 DocumentView | Done: `DocumentContext` heads the document in the modal, drawer and entity page with the History › Collection crumb, "More from <voice>/narrative/place" links (FilterBar query params) and Previous/Next neighbours (modal swaps in place; drawer/entity navigate). Done: the body's quote/citation/facsimile/teaser/transcript styles are one tokenised stylesheet (`ds/document.css`, scoped `.hx-doc`), replacing the selector pairs in `PopUp.css` and the page-dependent rules in `History.css` (the boxed-grey teaser and `.thumbbox` legacy styles were dropped; every route now shows the same plain reading style). Container chrome (modal sizing, drawer head/foot) intentionally stays with its container. |
| 4 person lens | Done. `SubjectRail` shared by the witness and Joseph Smith pages; KC decided (2026-11-29) to KEEP the heatmap rather than build `LifeStrip`; it is re-tokened off blue/orange to ink + gold. |
| 5 SSR parity | Done for this scope: SSR `/history/lost-116-pages` now groups by narrative (with the declared gap) like the app; `lib/historyNarratives.ts` + `lib/historyCollections.ts` mirror the app tables and `test/unit/history-parity.test.ts` fails on drift (narratives; collections ⊆ sections registry). History route tests pass. `describe()` already uses event-year ranges. Per-language sitemaps are out of scope for this spec (already tracked separately; they ship only with the usual crawl verification). |

Pre-hydration: `frontend/webapp/index.html` paints an app-shell (header/sidebar/bottom bar) inside `#root`; sidebar guest progress shift fixed. See `docs/audits/2026-11-29-history-lost-pages-space-and-layout-shift.md`.

Regression check: `node scripts/history-audit/layout-check.mjs` (all History pages × desktop/phone, CLS ≤ 0.1, no horizontal scroll, grid columns follow item count, document popup walk). Latest run: all pass; worst CLS 0.087 (witness page, phone — dev-server lazy CSS makes the rail facts' line-height arrive late; Roboto Condensed fallback now matches the real face's widths and line box exactly).

Final pass (2026-11-29): `josephNewYork` placeholder deleted (+ its test); `History` vitest step added to `ci-build.yml` (the browser harness needs a live app/backend so it stays a dev-host check; `--shots=DIR` saves screenshots); visual check of every History page caught the "In his own words" badge appearing on reporters' firsthand accounts on the Joseph Smith page — fixed via a `subject` prop on `HistorySourceCard` (badge only when the speaker is the page's subject) with tests. Latest layout run: all pass; worst CLS 0.039 phone-translation / 0.021 witness desktop (heatmap width convergence); witness phone 0.000. The witness rail's cause was `label()` returning blank until the dictionary loads, plus a short skeleton; both fixed. It reproduced on a bundled build, so it was not a dev artifact.
