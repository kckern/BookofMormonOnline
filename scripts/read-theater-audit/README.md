# Read / Study / Theater / Map / Timeline layout checks

`node scripts/read-theater-audit/layout-check.mjs [http://localhost:8201] [--max-cls=0.1] [--shots=DIR]`

Opens Discover (`/`), Read (canonical, `/read/1-nephi/1` and a verse deeplink), a Study
page, Theater, Map and Timeline at desktop and phone widths in light and dark, and fails
on layout shift above the threshold, horizontal scroll, or a regression of the
2026-11-30 audit fixes (listed at the top of the script): endless Read skeleton on
book-only slugs, the three-row phone Read header, the light chapter-grid fill in dark
mode, the slate-blue page canvas, the blue map canvas, the black Theater Illustrations
panel before Play, and the bottom bar lighting Study over Discover at `/`. `/timeline`
must stay the legacy Leaflet view (the grid timeline was pulled on purpose).

Study deeplinks (`/lehites/1`, and `/lehites/79`, a quote nested in `lehites/78`) must
render the deeplinked rows open and stay under CLS 0.02. Before 2026-11-30 the campaign
expanded the row ~1.5s after the sections rendered (CLS ~0.13 phone, 0.044 desktop); the
rows are now open in the same commit as the sections.

On the Vite dev server first loads are slow (lazy chunks behind the route loader); run
it against a bundled build for the cleanest numbers.
