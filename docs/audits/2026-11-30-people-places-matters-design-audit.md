# People / Places / Matters design audit (2026-11-30)

Screenshot-driven pass over `/people`, `/places`, `/matters` and their entity pages
(`/people/nephi1`, `/places/zarahemla`, `/matters/lehis-bed`), modelled on the History
audit: filmstrips at 100/300/600/1000/2000/5000ms plus full-page shots, desktop 1440 and
phone 390, light and dark, CLS with sources. Guard: `scripts/people-places-matters-audit/layout-check.mjs`.

## Defects, by visual severity

| # | Defect | Status |
|---|---|---|
| 1 | Index cards sat as hollow white (dark: black) boxes for 2-5s: all 188-476 card pictures requested at once, in no useful order | Fixed: lazy CardImage with a placeholder tone (06d790a4) |
| 2 | Dark entity pages: related-item cards stayed white while their names turned white (titles invisible); scripture chips invisible | Fixed (cedcbc83) |
| 3 | Entity pages (desktop): the rail carried every list and ran 1,000-1,500px past the prose beside dead paper | Fixed: lists full width in columns under the prose (e8a4d08a) |
| 4 | Dark index badges (Nephite/Lamanite...) were blank pills; Places "Old World" strip ~1.3:1; header/footer type icons black on dark; Matters footer a light band | Fixed (cedcbc83) |
| 5 | Literal `Mosiah<sup>2</sup>` printed in entity prose (token labels carry markup) | Fixed (2a325741) |
| 6 | Cold visit CLS 0.08-0.12 on /people, /places: filter chips grew 29→34px when labels loaded | Fixed (400ce566) |
| 7 | Index title blank until the dictionary loads | Fixed: English fallback (06d790a4) |
| 8 | People card names: short ones flush left, wrapped ones centred | Fixed (06d790a4) |

## Remaining (not fixed here)

- Phone entity pages: the people Relationships list is a right-aligned single column with a wide
  empty left side. That is `Relationships.js`, owned by the relationships audit.
- Shell: a navy full-panel loader flashes on cold desktop loads (Main.js, out of scope).
- Filter chip labels still appear blank for ~1s on a first-ever visit (width grows; height no
  longer does). Seeding list labels in `labelSeed.js` would fix it; that file belongs to the shell work.
- Phone /places: the dark "Selectors" button and its search button differ in height.
- Places "Old World" strip overlaps the map label on map-style artwork (Judah, Israel).
