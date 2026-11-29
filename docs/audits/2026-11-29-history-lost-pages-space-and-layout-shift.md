# /history/lost-116-pages — space and layout-shift audit (2026-11-29)

Method: Playwright against the CRA dev server (:8201), 1440×900 and 390×844, `PerformanceObserver('layout-shift')` plus element-height snapshots every 150 ms from navigation commit. Harness: re-runnable from the session scratchpad; the logic is "record shifts + height of header/breadcrumb/title/intro/controls/first card over time".

## Space (24 sources, 10 narrative groups)

| | Before | After |
|---|---|---|
| Desktop page height | 8,300 px | 5,807 px (-30%) |
| Phone page height | 15,213 px | 11,002 px (-28%) |
| Avg teaser block | 224 px | 78 px |
| Avg facets block | 44 px (own row, unpadded) | 18 px (chips in header; chain in footer) |
| Card layout | per-group masonry, 4/3/2/1 column tracks regardless of count; 6/10 groups left 1–2 columns empty | CSS grid whose columns follow the group's item count (1 → single 40rem column, 2 → two, 3+ → three) |

Causes and fixes: see `docs/specs/2026-11-29-history-design-system.md` (tokens `history-tokens.css`; `ds/CardGrid`, `ds/JumpBar`, `ds/SectionHeader`). Also fixed: Bootstrap `mark` padding put a stray space before punctuation in the highlighted quote (`drunk .”`); Identicon removed from the card header; `Witnesses.css` missing brace that swallowed `.witness-hero-name`; blue firsthand badge / facet / hover blues replaced with ink + gold.

The empty "lost middle period and Aminadi" group is intentional (a declared `gap`); it now renders as a gold-washed gap block under a normal section header.

## Layout shift (pre-hydration heights)

Baseline CLS 0.009 desktop / 0.000 phone — low only because everything that moves is below the fold. Timeline (desktop): body empty until ~1.1–1.6 s (header), page chrome ~2 s, data ~2.8 s.

| Finding | Status |
|---|---|
| Controls row (30 px) absent until data arrives, pushing the list down | Fixed: row reserved (`min-height`) from first paint |
| 40vh spinner swapped for an 8,185 px page (scrollbar jump) | Fixed: skeleton with real grid/card geometry, reduced-motion aware |
| `.dateChip` 5 → 21 px when the web-font swaps in | Fixed: fixed-height chip |
| Sidebar user block collapses 35 px at ~3 s (`.settings 172→137`, nav 228→193) | Fixed: the progress bar (24 px + margins) showed on first render then collapsed for guests; it now stays hidden unless logged in (`Sidebar.js:510`). |
| Breadcrumb 20 px, title 42/84 px, intro 21 px, header 60 px | Stable once painted; but the **body is blank for 1–2 s** before any of it (CRA bundle). Reserving those needs SSR/app-shell work, not CSS. |

After: CLS 0.002 desktop / 0.004 phone (residual = font-swap sub-pixel text moves).

## All History pages (layout shift, desktop 1440 / phone 390, CRA dev server)

Measured with the same harness after the work. "Before" is the first measurement on that page (Lost Pages: baseline above; the others were first measured after the shared-grid migration, so their "before" includes the new grid but not the font/intro/hub fixes below).

| Page | CLS desktop | CLS phone | Notes |
|---|---|---|---|
| /history (hub) | 0.043 (was 0.138) | 0.010 | sampler space reserved while archives load |
| /history/lost-116-pages | 0.002 | 0.004 | |
| /history/translation | 0.000 | 0.031 | card footers, below the fold |
| /history/reception/1835 | 0.011 (was 0.012) | 0.024 (was 0.122) | async title + intro height reserved; residual = card-footer reflow in a row |
| /history/joseph-smith | 0.003 | 0.003 | |
| /history/witnesses (index) | 0.072 | 0.001 | not investigated further; under the 0.1 "good" line |
| /history/witnesses/:slug | 0.064 | 0.087 | rail facts/bio re-wrap + heatmap; under 0.1 but the highest remaining |
| /history/1820s-ny-pa | 0.000 | 0.000 | empty-state page |

Fixes found by this wider pass: Roboto Condensed loads late from a third-party host with `font-display: swap`, so every text block reflowed when it arrived. Added a metric-matched fallback face (`Roboto Condensed Fallback`, Arial at 88.8% / 84.1% for 400 / 700, measured against the real face) ahead of `Arial Narrow` in the app's font stacks, plus preloads of the latin 400/700 files in `index.html`. Reception's title (label arrives async) and markdown intro now reserve their measured heights. Hub cards reserve the sampler's space until the archive lands.

Known residuals: witness-page rail and heatmap shifts; the hub's "coming soon" card still disappears once flags resolve. Every page is under the 0.1 "good" threshold; the worst is 0.087 (witness page, phone).

## The `Unexpected token '<'` console error

Reproduced on `/about` as well as every History page, so it is not History code. Verified in this session: the dev server answers the obfuscated analytics-proxy script path with `200 text/html` (the SPA fallback) — the Clicky anti-adblock proxy path is served by the Next front door in prod and has no equivalent on the Vite dev server. (An earlier audit note reached the same attribution; I confirmed the response type myself.) It does not occur through the Next proxy; not checked against a prod build.

## Follow-up (witness pages) — corrected

An earlier version of this note blamed a dev-server artifact (lazily injected CSS). That was wrong: the same shift reproduced on a bundled `vite build` + `vite preview` (phone 0.087). Real causes, found by tracing row heights over time:

1. The fallback face matched widths but not line boxes (1.02/0.97em vs the real 1.17em) — fixed with ascent/descent/line-gap overrides (witness index → 0.000).
2. `label()` returns `" "` until the translation dictionary loads, so every date in the rail rendered blank and then re-flowed (rows 31/37/31/30 → 37/37/37/36px). `ds/formatDate.js` and `_Common/entity/displayDate.js` now use `labelOr` with English fallbacks, so first paint equals final paint.
3. The heatmap loading skeleton was 295px against a real 302 (desktop) / 425 (phone); now matched.

Result: the rail is stable from first paint (verified by sampling heights every 60ms); witness page CLS 0.053 desktop / 0.053 phone (was 0.059 / 0.087). The residual is the heatmap's own meta strip moving ~23px as it mounts (not label-driven; not yet fixed). Repeatable check: `scripts/history-audit/layout-check.mjs`.

Last fix: the heatmap measured its width in `useEffect`, so it painted at an unmeasured size and then grew ~23px (402→425px on phone). The first measurement now runs in `useLayoutEffect` (before first paint), with the skeleton's height as a `min-height` floor. Witness/Joseph pages: phone CLS 0.000; desktop 0.021 (Whitmer/Emma) — the heatmap's ResizeObserver width converging over ~25 small steps, a documented bounded loop in that component, left as is. Joseph Smith 0.000 both.
