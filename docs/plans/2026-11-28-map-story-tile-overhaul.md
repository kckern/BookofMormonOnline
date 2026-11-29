# Map story tile — assessment and overhaul plan (2026-11-28)

**Scope:** the Home/Discover `tile-mapstory` journey player only
(`frontend/webapp/src/views/Home/tiles/MapStory*.js`, `mapStory*.js`,
`Sampler.css` map-story block). Live on prod behind `mapStoryTile` at 25%.
Supersedes the stale `2026-08-08-map-story-tile-overhaul.md` (all nine of its
tasks shipped; this document starts from the tile as it is today).

**Evidence base:** code read end to end; the four prior audits; fresh
desktop/phone light + phone dark captures at moves 1, 10, 19, 20 and the
completed frame (`docs/audits/home-discover-audit-2026-10-15/tiles/mapstory-2026-11-28/`,
gitignored); the dev GraphQL corpus (`{ mapstory { … } }` on :5006, read-only);
section heights measured in the harness.

**Status:** Phase 1 reviewed and committed (`d00c77be`). Phase 2 below is
**implemented, tested and left uncommitted** for review (file list at the
end). Phase 3 (phone placement) landed separately as `4c672d2a`. Nothing
pushed, nothing touched on prod, flag unchanged.

---

## 1. Assessment

### The content is better than the tile

The corpus is strong: 55 stories, 42 with 2+ moves, 31 eligible for the
sampler (it requires 3+ coordinate-complete moves). **Every move has a 20–40
word narrative sentence, a scripture ref and a travelling party.** Median story
is 5 moves / 5 places; 16 stories have 3 or fewer moves; 6 have 10+
(Recolonization Limhi at 20 moves is the outlier the captures used). That is a
"story in N scenes" with built-in links into the text, which is exactly what a
Discover tile should trade in. The tile presents it as GIS playback.

### Ranked weaknesses (before Phase 1)

| # | Weakness | Evidence |
|---|---|---|
| 1 | **The first frame answers none of the five-second questions.** Which story, what it is about, where it runs. The story's own description appeared only on the completed card — after ~2 minutes for the 20-move story (travel 1.4s + dwell up to 8s per move; the 240ms/word pacing is right for reading but means ~6.4s a move). The route (A → B) was a 0.68rem footer line. The premise was literally the last thing shown. | `desktop-t0.png`: green blob, three labels, a "3 places" pill, two faces, "MOVE 1 OF 20". `MapStoryTile.js` complete card was the only consumer of `data.description`. |
| 2 | **Autoplay-on-scroll was the wrong contract for a feed**, and the code shows it: six separate pause rules (offscreen, tab hidden, Tab key, click in card, map drag, reduced motion) exist to stop the tile from replacing the sentence under the reader. The tight per-move camera (active leg + 1) that autoplay needed made the opening frame a context-free hop: two lakes of green and a blue corner. The whole-journey frame — the most legible frame in every capture — was only ever reached at the end. | `desktop-t0.png` vs `desktop-complete.png`; `MapStoryTile.js` `playing =` expression and the `onKeyDownCapture` / `onClickCapture` / `onMapInteraction` handlers. |
| 3 | **Map vocabulary a reader has to learn**: "3 places" pills (places of what? tapping jumps to a future move), a Now/Visited/Later legend (needed because the encoding is not self-evident), dashed grey "old" legs vs dashed red "active" vs solid red "recent", leader lines on almost every label, "story resumes elsewhere" (a data discontinuity surfaced as prose), unlabeled red dots (four of them at move 19), a `¹` footnote-style digit on "Lamanite King¹". | `desktop-move-10.png`, `desktop-move-19.png`, `MapStoryCard.js` detached pill, `mapStoryLayout.js` `clusterFutureStops`. |
| 4 | **Three arrow-phrases in one tile, same voice.** Beat card "Land of Amulon → Land of Shemlon", footer "Land of Amulon → City of Zarahemla", and at move 1 both start with the same words. The complete card then repeated the route as its heading. | `desktop-t0.png` card + footer. |
| 5 | **Height and placement.** 684px tall on desktop (a 363px masonry column), 723px on phone = 86% of an 844px viewport. It is the `FIXED_TAIL` tile, rendered once at the end of the first batch: **3,174px down on desktop, 10,387px down on phone** (12 screens). On phone the 25% rollout is measuring almost nobody. The beat stage is sized to the tallest beat (B2 sizers, a correct anti-CLS decision) so short beats show 60–110px of blank card above the "Traveling:" foot. | Harness `tileTopInDoc`; `Sampler.js:49 FIXED_TAIL`; every capture's card. |
| 6 | **Information hierarchy inside the card.** The sentence — the one thing with reading value — is 0.77rem grey under a bold place pair, a ref chip and a thumbnail row; the people are both faces on the map and a text line. | `MapStoryCard.js`, `Sampler.css .mapStoryDesc`. |
| 7 | **Engineering weight.** ~2,050 lines of JS + ~560 of CSS and 60+ tests for one tile; the OpenLayers renderer has no jsdom coverage; the git log is seven rounds of symptom fixes (sizers, hint rows, hit areas, hysteresis, retether) that each patch a consequence of "autoplaying map video in a feed". | `git log -- MapStoryTile.js`. |

What is genuinely good and must be kept: `mapStoryPath.js` (per-move legs,
no invented connections, distinct stops), the collision solver in
`mapStoryLayout.js` (labels never overlap at 343px), the OL renderer's
retether-per-frame and lazy mount, the per-beat sizers (no CLS), the touch
contract (one finger scrolls, two pan), the a11y channel (text equivalent +
labeled range), and the house-palette discipline already enforced by tests.

### Verdict

Not a fix set: an **overhaul of the presentation contract**, not of the
machinery. The map renderer, geometry and layout stay; what changes is what
the tile *is*: a still that tells you the story, with playback as an opt-in,
instead of a player you have to wait for. Most of that is small code.

---

## 2. Design

### The tile as a still (Phase 1 — done)

1. **Header is the five-second read.** Eyebrow `Map` (→ `/map`), title
   (→ story), **the story's description as a two-line dek**, then one meta
   line: `Land of Amulon → City of Zarahemla   20 moves · 10 places`.
   The footer is only the artwork credit + Explore. The complete card no longer
   repeats the description (it keeps route + full cast).
2. **Opens paused on scene 1 over the whole journey.** Nothing moves until the
   reader presses Play — for everyone, not just reduced-motion. The camera
   frames the whole journey while browsing (open, scrub, Prev/Next); it only
   tightens to the active leg + 1 trailing during live playback, and glides
   back out when playback stops. Pure rule: `cameraLegIndices()` in
   `mapStoryPath.js`.
3. **The map shows the shape of the story from frame one.** Legs still to
   come are faint dashed context (`legVisibility` future → 0.22, was hidden);
   places still to come are plain small dots (no "N places" pills —
   `clusterRadius: 0`, only coincident stops group). Active leg bold oxblood
   with the white casing; recent legs red fading; old/future faint.
   Labels unchanged: active from/to + origin/terminus are required, visited
   names when they fit.
4. **Dark mode:** the frame stays the artwork's sea colour (the whole-journey
   camera often shows the art's edge; the dark override painted a gutter).

Measured result (harness, light): desktop 363×737 (was 684), phone 343×784
(was 723) — the dek costs ~50px; see Phase 2 for where to win it back.
Phone `scrollWidth − innerWidth = 0`. All 44px targets intact.

### Phase 2 — collapse the bands (done 2026-11-28, uncommitted)

Goal: a shorter tile whose text hierarchy matches its value. KC's decisions on
the open questions are folded in (keep "Move"; digit-in-title rule for
multi-word names).

1. **One 44px control row** replaces the status row + transport:
   `[▶] [‹] MOVE 3 OF 20 ───●── [›]`. The range input stays a labeled slider
   (4px track, 16px thumb; 44px hit on coarse pointers — F2 guard kept) sitting
   beside the counter inside the row. The Now/Visited/Later legend is gone:
   with the whole journey always in frame, marker size and colour carry it.
   While the reader explores the map, the paused hint takes the counter's and
   slider's place in the same fixed-height row (A1/B2 kept); Recenter unchanged.
2. **Sentence first.** `MapStoryMoveCard` body is now: the narrative sentence
   (0.88rem, #222, 4-line clamp with the in-place Read more) → one meta row
   (ref chip · duration · `thumb From → thumb To` at 0.7rem/#444, 20px thumbs)
   → the Traveling foot. "story resumes elsewhere" is no longer narrated; a
   detached leg is still drawn dashed on the map (`legsOf().detached`).
3. **Party hidden on the opening still** (move 1, nothing played or scrubbed),
   shown from the first Play/scrub for good — pure `showsParty()` in
   `mapStoryPath.js`; the renderer remembers `touched`, skips the party as a
   layout obstacle while hidden and re-solves labels when it appears.
4. **Names:** new `castName()` in `textUtils.js` → `{ text, title }`.
   Single-word names keep the superscript ("Alma²"); a multi-word name drops
   the digit from the text and keeps it in `title` ("Lamanite King", title
   "Lamanite King 1"). Used by the beat card, the complete card's cast, the
   text equivalent and the map avatars. `displayPersonName` is unchanged.
5. **"Move" wording kept** (KC).

**The blank space under short beats.** The stage must stay the height of the
tallest beat (B2 sizers; otherwise stepping shifts the masonry column), so the
variance cannot be removed, only shrunk. Two things shrank it: the 4-line
clamp means the median sentence (21–31 words) no longer needs a Read more pill,
so the pill (~50px) is usually not in the reserve; and the meta row is one
line. Measured: stage 187 → 179px desktop, **221 → 179px phone**; move 1 of
the 20-move story (3 lines) now shows ~20px of slack, move 19 (4 lines) none.
What remains is line-count variance between beats, and is by design.

**Measured (harness, 20-move story):**

| | Before overhaul | After Phase 1 | After Phase 2 |
|---|---|---|---|
| Desktop tile (363px column) | 684px | 737px | **701px** |
| Phone tile (343px) light | 723px | 784px | **713px** |
| Phone tile dark | — | — | **713px** (a pre-existing specificity bug kept the dark phone frame at 292px, +22px; fixed) |
| Control band (status + transport) | 28 + 9 + 44 = 81px | 81px | **44px** |
| Beat stage (desktop / phone) | 187 / 221px | 187 / 221px | **179 / 179px** |

Also verified: all three transport buttons 44px; slider 44px tall on phone,
85px wide (desktop 105px) — coarse but the arrows are the precise control;
party `visibility: hidden` on the still and visible after Play; phone
`scrollWidth − innerWidth = 0`; Traveling foot reads "Amulon, Noah's Priests"
at the line's own size.

### Phase 3 — placement (done separately, `4c672d2a`)

`FIXED_TAIL` put the tile ~10k px deep on phone; phone now places it after
Contents. Not part of this diff.

### Interaction contract (after Phase 1)

| Reader does | Tile does |
|---|---|
| Scrolls past | Still: header + whole journey + scene 1. OL mounts at 20% visibility (unchanged); no timers run. |
| Presses Play | Steps at reading pace (unchanged timing); camera tightens per move; draws the leg; stops on the complete frame (Replay). Offscreen / hidden tab / reduced-motion rules unchanged. |
| Pauses, or taps Prev/Next/scrub/a map label | Paused browsing on the whole-journey frame; the chosen leg is bold, its two labels forced. |
| Drags the map | Paused, hint in the status row, Recenter pill (unchanged). |
| Taps the ref chip | Scripture popup (unchanged). |
| Taps title or Explore | `/map/internal/story/:slug` — the same story, playing from the start. |

### Non-goals

Sampler placement (Phase 3 note only), story selection quality, map artwork,
the full map page, any new blue.

---

## 3. Tests and verification

### Unit (vitest, `cd frontend/webapp && npx vitest run src/views/Home/tiles`)

Baseline 949 → **955 green** after Phase 1 (+6, 0 removed, 9 rewritten).

- `mapStoryPath.test.js`: future legs are faint context (not 0) and fainter
  than the trailing tail; `cameraLegIndices` frames the whole journey while
  browsing, active+1 only while playing, all on complete, `[]` for an empty
  story.
- `MapStoryTile.test.js`: opens paused on scene 1 (no step after 60s), premise
  and route in the header, no footer route, complete card has no description;
  no empty dek when the story has none; Play → steps → holds on complete;
  Pause freezes; keyboard Tab / card click / hidden tab / offscreen pause an
  *explicit* playback; reduced motion opens on the same still and Play
  hard-cuts (`animate=false`); i18n-fallback test now expects "Play journey".
- Unchanged and still green: palette guard (no off-palette blue), B2 sizers,
  F1 artwork extent + `#85cbf7` frame, F2 44px hits, A1/B2 hint row, C5 gold
  focus ring.

Phase 2 (955 → **964 green**, +9; 1,100 across all of Home):

- `mapStoryPath.test.js`: `showsParty` — hidden on the opening still; shown
  by Play, a scrub, or the complete frame; stays once shown.
- `MapStoryTile.test.js` (new `describe` "overhaul Phase 2"): exactly one
  `.mapStoryControls` row with three buttons, one range input and the counter;
  no `.mapStoryPlaybackStatus` / `.mapStoryLegend` in DOM or CSS; row and
  buttons 44px in CSS. Sentence first: `.mapStoryDesc` precedes
  `.mapStoryBeatMeta`, the leg and ref live in the meta row, two thumbnails,
  desc font-size > leg font-size, desc not #555. `Lamanite King1` renders
  without digit/superscript in text and aria, with `title="Lamanite King 1"`;
  `Alma2` → `Alma²`. Four-line clamp (`--clamp-lines: 4`). Party: renderer
  calls `showsParty(` and `.mapStoryTravelerParty.isIntro` is
  `visibility: hidden`.
- Rewritten: A1/B2 hint test (hint in the 44px control row, counter returns
  after Recenter); the discontinuity test (dashed leg via `legsOf`, no
  "story resumes elsewhere", no `.mapStoryDetached`); A4 drops the legend
  size assertion.
- Unchanged guards still green: palette, B2 sizers, F1 artwork + sea, F2 44px
  hits incl. the coarse 44px scrubber, C4/H3 in-place Read more, C5 gold ring,
  R6 A1 leg row.

### Harness (`scripts/home-audit/tileharness.mjs`, dev Vite on :8201)

Driver used for this work: `mapstory-walk.mjs` in the session scratchpad
(loads `/home?ff=mapStoryTile:100`, scrolls to `tile-mapstory`, measures
sections, scrubs to moves 1 / mid / last−1 / last, presses Next for the
complete frame, screenshots each). Checklist for review and for Phase 2:

1. `VP=desktop|phone`, `SCHEME=light|dark`: opening still shows title, dek,
   route line, whole journey (origin + terminus + first destination labelled),
   no "places" pill, Play (not Pause) as the primary control, `step` 0 after
   10s.
2. Press Play: camera tightens, leg draws, card advances at reading pace;
   Pause glides back to the whole journey.
3. Scrub to the last move: all legs visible, no label overlap at 343px
   (`labels` from the driver, eyeball the PNG).
4. Complete frame: route heading + cast, no repeated premise.
5. Phone: `document.documentElement.scrollWidth === innerWidth`; CTA, arrows,
   Play ≥ 44px; no horizontal overflow at 390.
6. Dark: frame edge is the sea, not a dark gutter.
7. Reduced motion (`page.emulateMedia({ reducedMotion: "reduce" })`): same
   still; Play hard-cuts; no CSS transitions on overlay nodes.
8. Korean host (`?lang=ko` or the ko host) once labels rows exist: no
   `mapstory_` keys leak (unit test covers the fallback path).
9. A 3-move story (force a seed via `/home?seed=`; the sampler keys on
   `MD5(guid:seed)`): the still still reads; counts line correct.

Prod verification after merge is the usual `prod-smoke.mjs` plus one phone
capture of the tile with `?ff=mapStoryTile:100`.

---

## 4. Change sets

### Phase 1 (committed `d00c77be`)

| File | Change |
|---|---|
| `frontend/webapp/src/views/Home/tiles/MapStoryTile.js` | Opens paused (not complete) for everyone; reduced-motion listener only pauses; header = eyebrow / title / dek (`data.description`) / meta (route + counts); footer = credit + Explore; complete card no longer receives the description. |
| `frontend/webapp/src/views/Home/tiles/MapStoryCard.js` | `MapStoryCompleteCard` drops the description prop/clamp. |
| `frontend/webapp/src/views/Home/tiles/MapStoryTileInner.js` | Camera via `cameraLegIndices` (whole journey unless playing); re-frames on `playing` changes; future legs drawn as faint base context; `clusterRadius: 0` (no "N places" pills). |
| `frontend/webapp/src/views/Home/tiles/mapStoryPath.js` | `legVisibility` future → `{ role: "future", opacity: 0.22 }`; new `cameraLegIndices()`. |
| `frontend/webapp/src/views/Home/Sampler.css` | `.mapStoryHeader` single column; new `.mapStoryDek`, `.mapStoryMeta`, `.mapStoryRoute` (+ dark); footer-route rules removed; dark frame keeps the sea colour; 480px block simplified. |
| `__tests__/mapStoryPath.test.js`, `__tests__/MapStoryTile.test.js` | As listed in §3. |

Revert switch if KC wants autoplay back: the two `useState` initialisers in
`MapStoryTile.js` (`paused`, `complete`) — everything else stands on its own.

### Phase 2 (uncommitted, on `dev`)

| File | Change |
|---|---|
| `frontend/webapp/src/views/Home/tiles/MapStoryTile.js` | Status row removed; one `.mapStoryControls` row: Play · Prev · `.mapStoryTrack` (counter + slider, or the paused hint) · Next. `personName` via `castName().text`. |
| `frontend/webapp/src/views/Home/tiles/MapStoryCard.js` | Sentence-first move card (desc → meta row with ref/duration/leg → foot); 4-line clamp; detached pill removed; `Cast` spans with `title`; `journeyTravelers` returns `{ names, overflow }`; thumbnails 20px; bullet gets `.mapStoryBullet`. |
| `frontend/webapp/src/views/Home/tiles/MapStoryTileInner.js` | `touched` state + `showsParty`; party skipped as a layout obstacle while hidden, `.isIntro` + `aria-hidden`, relayout when it appears; avatar titles/initials via `castName`. |
| `frontend/webapp/src/views/Home/tiles/mapStoryPath.js` | New `showsParty()`. |
| `frontend/webapp/src/views/Home/tiles/textUtils.js` | New `castName()` (multi-word name: digit to `title`). |
| `frontend/webapp/src/views/Home/Sampler.css` | Control row (44px) + `.mapStoryTrack`; legend/status rules removed; hairline slider (4px track); `.mapStoryDesc` primary (0.88rem/#222, dark #ececec); `.mapStoryLeg` meta (0.7rem/#444); meta-row gaps; `.mapStoryTravelerParty.isIntro`; bullet rule scoped to `.mapStoryBullet`; dark-phone frame height fix in the 480px block; `.mapStoryDetached` rules removed. |
| `__tests__/mapStoryPath.test.js`, `__tests__/MapStoryTile.test.js` | As listed in §3. |
