# First-visit heuristic evaluation: desk review (2026-11-30)

Method: desk review of code and markup using [ux-evaluation-template.md](../reference/ux-evaluation-template.md) (Nielsen's 10 heuristics, severity 0-4), plus a small number of Playwright measurements against `http://localhost:8201` (desktop Chrome UA, service workers blocked, signed out, no community/message areas captured, nothing committed). Dev build of the working tree on branch `dev`. One evaluator (Claude); no second reviewer.

Scope (first-visit flow): Discover at `/` (`views/FrontDoor`, `views/Home`), start reading (`views/Read`), sign in / sign up (`views/User/SignIn.js`, `SignUp.js`), create or join a study group (`views/_Common/Study/StudyGroupSelect.js`, `StudyGroupAdmin.js`). Inputs read: `docs/audits/2026-06-13-a11y-inventory.md`, `2026-06-13-app-wide-a11y-pass.md`, `2026-10-15-home-discover-tile-audit.md`, `2026-11-01-ux-decruft.md`, and the `*-ux-audit.md` files (view-specific, mostly timeline/chiasmus/witnesses/facsimiles; none cover this flow end to end). The frontdoor decision is documented in `views/FrontDoor/frontDoorView.js:1-12`: first visit gets Discover, a returning or signed-in visitor gets Read.

All file paths below are relative to `frontend/webapp/src/views/`.

## What a desk review cannot judge

- Real devices: touch target feel, one-handed reach, on-screen keyboard covering fields, iOS Safari quirks (sticky hover, 100vh, rubber-banding), Android back button. Nothing here was run on a phone.
- Screen-reader speech: NVDA, VoiceOver and TalkBack output, virtual cursor behaviour and rotor order. Findings about names, roles and headings are inferred from markup and an emulated DOM walk, not heard. Use [screen-reader-checklist.md](../reference/screen-reader-checklist.md).
- Real keyboard feel and focus visibility on real backgrounds (the ring was measured as a computed style only). Use [keyboard-journey-checklist.md](../reference/keyboard-journey-checklist.md).
- Comprehension and first impression: whether the Discover page tells a newcomer what the site is for, whether "study group" is understood, whether the sign-up ask feels fair. That needs [usability-test-plan.md](../reference/usability-test-plan.md).
- Visual quality, colour contrast over images/gradients, dark-mode legibility, motion, and performance on slow networks.
- Anything behind a login, any live chat behaviour, and anything the backend returns (copy in groups, notifications).
- Content in other languages (Korean and other locale hosts, pseudo-locale overflow).

Confidence key: **read** (from code), **measured** (Playwright DOM/computed-style probe, headless), **needs device** (cannot be settled without hardware/AT).

## Summary

19 findings: sev 4: 0, sev 3: 9, sev 2: 8, sev 1: 2, sev 0: 0.

| ID | Sev | Heuristic | Component | One line |
|---|---|---|---|---|
| H1 | 3 | 4, 6 | Shell, Sidebar, Read, Sampler | No h1 anywhere; first heading in the DOM is an h6 "Select Language" |
| H2 | 3 | 7 | Main shell | No skip link; sidebar and header precede `<main>` |
| H3 | 3 | 5, 6 | SignIn, SignUp | Fields labelled only by placeholder and emoji |
| H4 | 3 | 5, 9 | SignUp | Validation armed by mouse hover; keyboard/touch get no feedback; password rules shown after failure |
| H5 | 2 | 9 | SignUp, SignIn | Wrong or generic error messages (network failure reported as login failure) |
| H6 | 2 | 7 | SignIn, SignUp | `autoComplete="off"` on passwords defeats password managers |
| H7 | 2 | 1, 10 | Header | First-time visitor sees "Guest, 0.0% Completed"; sign-in is not an obvious next step |
| H8 | 2 | 1, 4 | Mobile header | Whole header is one link; progress bars carry fixed `aria-valuenow` values |
| H9 | 3 | 1, 4 | Sidebar search, scripture card | Focus outline removed with no visible replacement |
| H10 | 3 | 3, 4 | PopUp, Commentary | Core popups lack dialog semantics, focus trap and focus return |
| H11 | 4 | 7 | Read | Tab from page load did not move focus onto any element (**confirmed**, fixed 2026-11-30) |
| H12 | 1 | 2 | Read nav | Chapter buttons labelled with glyphs |
| H13 | 3 | 5, 6 | Create group form | Name and description inputs have no accessible name; headings not associated |
| H14 | 2 | 10 | Study groups | A newcomer cannot learn what a group is before creating one |
| H15 | 2 | 6, 10 | Sampler feed | Infinite feed with no reachable footer (About, Privacy, Terms) |
| H16 | 1 | 8 | Sampler | Duplicate and flat tile headings |
| H17 | 2 | 2, 6 | Header, sidebar | Interactive elements without names; logo image alt "logo" |
| H18 | 3 | 9 | App shell | No route- or app-level error boundary on the first-visit path |
| H19 | 2 | various | Carried from 2026-06-13 | duplicate-id 51, region 56, color-contrast 26, heading-order 13 still open |

## Findings

### H1 - No h1; first heading is an h6 from the language menu (sev 3)
- Heuristics 4, 6. Where: `/`, `/home`, `/read/1.nephi.1`, desktop 1280, light, guest. Component: `_Common/Sidebar.js` LanguageSelect > `DropdownItem header` (renders h6), `Read/Read.js`, `Home/tiles`.
- Evidence: `_Common/Sidebar.js:413` renders `<DropdownItem header>{label("lang_select")}</DropdownItem>`; Read's page title is an h3, `Read/Read.js:592`. Measured heading outline: `/` = h6 "Select Language", h3 "Reading Plan", h4 ..., h3 ...; `/read/1.nephi.1` = h6 "Select Language", h3 "1 Nephi 1", h4 section headings. No h1 on either. The 2026-06-13 inventory lists `heading-order` 13 open.
- Reproduction: open `/`, list headings (NVDA H key or `document.querySelectorAll('h1,h2,h3,h4,h5,h6')`); expected: one h1 naming the page, no skipped levels; actual: h6 first, no h1.
- Impact: screen-reader users navigating by heading land on a language-menu heading first and cannot find the page title; weak document outline hurts orientation.
- Fix: render the chapter/page title as h1 (Read.js:592; Discover needs a visually hidden or visible h1); make the language header a non-heading (`<DropdownItem header tag="div">` or `role="presentation"`). Confidence: measured + read.

### H2 - No skip link (sev 3)
- Heuristic 7. Where: every route, keyboard users. Component: `_Common/Main.js`.
- Evidence: `_Common/Main.js:197` `<main className="main-panel" id="main-panel">` follows the Sidebar; no skip link exists (grep of `skip` in `_Common` finds only unrelated ATV parser hits; measured `a[href^="#"]` skip anchor: none). On `/`, Tab stops 1-8 (measured) are header progress, a focusable logo image, preferences, search input, then primary nav (Discover, Contents, Study, Read) before any content.
- Reproduction: load `/`, press Tab repeatedly, count stops to the first tile. Expected: first stop "Skip to main content". Actual: 9+ stops of chrome, repeated on every page.
- Fix: add a visually-hidden-until-focus first link targeting `#main-panel` (make `<main tabIndex={-1}>`). Cover with an L1/L2 test per the strategy spec. Confidence: measured.

### H3 - Sign-in and sign-up fields have no visible or programmatic labels (sev 3)
- Heuristics 5, 6, 2. Where: `/home/user` signed out, sign-up reached from the sign-in card. Component: `User/SignIn.js`, `User/SignUp.js`.
- Evidence: each field is `<InputGroup><InputGroupText>👤</InputGroupText><Input placeholder={label(...)} .../>` with no `<label>`, `aria-label` or `id`-linked label: `User/SignIn.js:58-79`, `User/SignUp.js:105-151`. The emoji addons (👤 🔑 ✉️ 📍 🏷️) are read as "bust in silhouette" etc. The confirm-password input has no `id` and the zip field is optional but not marked as such.
- Impact: once the user types, the placeholder disappears so a 6-field form (username, name, email, zip, password, confirm) has no visible field names; screen readers get at best the placeholder; emoji add noise. WCAG 1.3.1, 3.3.2, 4.1.2.
- Fix: real `<Label>` (visible, or `visually-hidden`) per field, `aria-hidden` on emoji addons, mark zip optional.

### H4 - Sign-up validation armed by mouse hover (sev 3)
- Heuristics 5, 9. Component: `User/SignUp.js`.
- Evidence: `validateForm` runs on `onMouseEnter` of the submit button (`SignUp.js:158`); only then does `validatonMode` turn on the red `req` classes and disable the button when not ready (`SignUp.js:105,156`). Keyboard and touch users never trigger it, so they submit blind and get server-side errors instead. The password rule (`pwRegEx`, `SignUp.js:10`: 8+ chars, upper, lower, digit, symbol) is only shown after the user types a non-matching password (`SignUp.js:169`), not before. `req` state is colour only.
- Reproduction: Tab through the form to the button and press Enter with an invalid email. Expected: field-level errors on blur/submit; actual: request goes out, generic error returns (see H5). Mouse user: button silently disables on hover with no reason announced.
- Fix: validate on blur and on submit, show requirements text under the password field up front, `aria-invalid` + `aria-describedby` for errors, never gate a state on hover.

### H5 - Misleading or generic error messages in sign-in/up (sev 2)
- Heuristic 9. Evidence: a rejected sign-up request shows the label `could_not_login` (`SignUp.js:44`) rather than a sign-up message; `SignUp.js:164` and `SignIn.js:89` use `fade` Alerts (reactstrap Alert has `role="alert"`, fine) but the message set is just a label key per failure. The Enter key submits only from the password field (`SignIn.js:76`), not from the username field.
- Fix: distinct network vs validation vs duplicate-username messages; submit on Enter from any field via a real `<form onSubmit>` (also replaces `document.getElementById` reads at `SignIn.js:30-31`, `SignUp.js:21-25`).

### H6 - Password managers blocked (sev 2)
- Heuristic 7. Evidence: `autoComplete="off"` on password inputs, `SignIn.js:78`, `SignUp.js:137,147`; no `autoComplete="username"`/`"new-password"`/`"email"` anywhere. Mobile first-time sign-up has to type a symbol-containing password by hand.
- Fix: `autoComplete="username"`, `"current-password"`, `"new-password"`, `"email"`, `"name"`. WCAG 1.3.5 and 3.3.8. Confidence: read.

### H7 - A first-time visitor sees a "Guest, 0.0% Completed" progress header; sign-in is not signposted (sev 2)
- Heuristics 1, 10. Component: `_Common/Header.js`.
- Evidence: `Header.js:102` sets the name to the "guest" label; mobile header `Header.js:114` links the whole bar to `/home/user`, where the sign-in card is the only entry (`User/User.js:119`); the progress percentage (`Header.js:127`) shows 0 to a visitor who has read nothing. Measured first Tab stop on `/`: "Guest 0.0% Completed". There is no "Sign in / Create account" control on Discover (checked in `Home/Sampler.js` and the tile registry). A newcomer has to guess that tapping "Guest" is how to sign in.
- Impact: unclear value proposition for creating an account; "0.0% Completed" is demotivating chrome for a brand-new visitor. Needs user testing to confirm (usability-test-plan task T6). Confidence: read + measured; reaction needs device/participants.
- Fix: label the entry "Sign in" for guests; hide or soften progress until the first chapter is read.

### H8 - Mobile header: one big link, progress bars with hard-coded values (sev 2)
- Heuristics 1, 4. Evidence: `_Common/Header.js:114` wraps the whole header in `<Link>`; `Header.js:138` and `149` give the two progress bars `aria-valuenow="15"` and `"30"` regardless of the real `completed`/`started` values used for the `width` style. A screen reader announces 15% and 30% for every user. The link's accessible name concatenates every text node inside. Needs device to hear.
- Fix: bind `aria-valuenow` to the computed values (or drop the role and expose one summary string); keep the link target small (name + avatar), not the whole bar.

### H9 - Focus outline removed with no visible replacement on the search input and scripture cards (sev 3)
- Heuristics 1, 4. Evidence: `_Common/Sidebar.css:131-133` `.sidebar .searchbox input:focus { outline: none; }` and `:138` hides the placeholder on focus; `_Common/ScripturePopup.css:134` `.samplerScriptureCard:focus { outline: none; }`. Measured on `/`: the search input at Tab stop 4 reports `outline-style: none` and no box-shadow (it may change border or background colour, which a computed-outline probe does not capture). Other controls do show an outline (`auto` 2-3px) and gold `:focus-visible` rings exist in places (`Matters.css:51`, `Map.css:869`, `ScripturePopup.css:135`).
- Impact: keyboard user loses their place when they reach search, the most important utility control. WCAG 2.4.7.
- Fix: replace with `:focus-visible { outline: 2px solid #c9a24b; outline-offset: 2px }`; verify the card (it is `tabIndex`-focusable only if the link inside is the stop). Confirm visually in both themes. Confidence: measured (computed style) + read.

### H10 - Commentary and entity popups lack dialog semantics, trap and focus return (sev 3)
- Heuristics 3, 4. Evidence: the strategy spec's ground-truth table lists `Commentary.js`, `PopUp.js`, `Drawer.js`, `HistoryDrawer.js`, `SearchPopUp.js` as not using `useModalA11y`; confirmed here: `_Common/PopUp.js` and `_Common/Commentary.js` contain no `role="dialog"` / `aria-modal` (only `role="tabpanel"` at `PopUp.js:44`, `Commentary.js:398`) and `Commentary.js:373` adds `tabIndex={0}` + a key handler on a wrapper. In contrast `ScripturePopup.js:87,124-128` does focus-in, trap, capture-phase Esc and restore. The popups are the product's main differentiator (commentary, people, places).
- Impact: screen-reader users are not told a dialog opened, Tab escapes into the background, Esc/focus return unreliable. Reproduce per [screen-reader-checklist.md](../reference/screen-reader-checklist.md) flow 2.
- Fix: adopt `useModalA11y` (`_Common/AppModal/useModalA11y.js`) in these components; L1 test for open/Esc/focus return. Confidence: read; behaviour needs AT.

### H11 - On Read, Tab from page load did not land on any element (sev 3, provisional)
- Heuristic 7. Where: `/read/1.nephi.1`, desktop Chrome headless, signed out. Evidence (measured): 304 focusable elements exist in the DOM; pressing Tab 12 times from load kept `document.activeElement` at `BODY` while the page scrolled (`body` top moved 0 to -588), whereas `/` reached header controls normally. Landmarks on Read: `main` only, no `navigation` landmark (on `/` there are two). Read's own previous/next controls sit in a plain `div` (`Read/Read.js:582`).
- Interpretation: either focus is being parked on an infinitely scrolling container, or Tab is being consumed by a scroll handler; I could not tell from a headless probe. This could be a headless artefact. Mark as **needs a human with a real keyboard** before ticketing; if real it is a sev 4 for keyboard users on the main flow. Confidence: needs device.
- Fix (if confirmed): find the focus sink; add `nav` landmark to chapter navigation; test with the strategy's keyboard sweep.
- **Result 2026-11-30: confirmed, not a headless artefact (sev 4).** Focus sink: `Read/Read.js` `handleKeyDown`, a `document` keydown listener, aliased `Tab` to `ArrowDown` ("next verse") and called `preventDefault()`, so the browser never moved focus and the page scrolled to the next verse instead. This is engine-independent (it would happen identically in real Chrome and Safari), so no device run was needed to settle it. Reproduced with Playwright (Chromium, real `keyboard.press("Tab")`, desktop 1366px): 15 presses on `/read/1.nephi.1` left `activeElement` on `BODY`; instrumenting `Event.prototype.preventDefault` showed the only caller was `Read.js handleKeyDown`.
- Fixed in the same pass: `Tab` removed from the reading shortcuts; modified keys (Alt/Ctrl/Cmd + arrows, e.g. Alt+Left = Back) and `SELECT` are left to the browser; the chapter previous/next buttons get a visible `:focus-visible` ring (the theme's `.btn:focus { outline: 0 !important }` had hidden it). L1 tests in `Read/__tests__/Read.test.js`. After the fix the first 15 presses land: skip link, header profile link, narration toggle, preferences, search, then Discover, Contents, Study, Read, Theater, Timeline, People, Places, Matters, Map, each with a visible ring. From the skip link, focus goes to `main`, then the next-chapter button, then the chapter grid.
- Remaining (not a trap, follow-up): the chapter grid puts 239 chapter links in the Tab order before the first verse (241 presses from the skip link to "1 Nephi 1:1-3"); consider a single-stop grid (roving tabindex) or a "skip to text" target. (`/read/1-nephi/1` showing an endless skeleton, seen during this check, was fixed separately in 7f9e84d2.) The `nav` landmark for chapter navigation is still open. Real-keyboard Safari spot check remains on the manual checklist.
- **Follow-up fixed 2026-11-30:** the chapter grid (`Read/components/ChapterNav.js`) is now `<nav aria-label="Chapters">` (label key `chapter_navigation`, English fallback via `labelOr` until the labels table has the row) with a roving tabindex: one Tab stop on the current chapter, Left/Right step a chapter, Up/Down move to the nearest cell in the adjacent visual row, Home/End jump to the ends, Enter opens; the grid swallows those keys so Read's document shortcuts do not also fire. Each cell is named by its chapter (`aria-label="Alma 32"`, `aria-current="page"` on the current one), which also covers H12 for the grid. Focused cell: gold `:focus-visible` ring outside a 1px dark ring, checked in light and dark. Measured with Playwright (Enter on the skip link, then Tab): 241 presses to "1 Nephi 1:1-3" before, 3 after (5 to the first verse link). L1 tests in `Read/__tests__/ChapterNav.test.js`.

### H12 - Chapter navigation labelled with glyphs (sev 1)
- Heuristic 2. Evidence: `Read/Read.js:587` `◀ {prevChapterRef}`, `:597` `{nextChapterRef} ▶`; disabled placeholders contain only `◀` / `▶` (`:590, :600`). Screen readers say "black left-pointing triangle" and the disabled ones have no name.
- Fix: `aria-label="Previous chapter: 1 Nephi 1"`, glyphs `aria-hidden`; a visually hidden "no previous chapter" text when disabled.

### H13 - Create-group form: inputs without accessible names (sev 3)
- Heuristics 5, 6. Where: Study > New group. Component: `_Common/Study/StudyGroupSelect.js`. Evidence: group name `<Input placeholder="" name="groupName">` has an empty placeholder and sits under an `<h5>` that is not a `<label>`, `:822-828`; description relies on a placeholder `label("who_group_for")`, `:835-841`; the admin edit form likewise uses placeholders and unlabelled addon images (`StudyGroupAdmin.js:196-216` `<img src={flag} />` with no `alt`). The privacy type radios are wrapped in `Label`, which is fine (`:855`). The "new group" button is `➕ {label}` (emoji, `StudyGroupSelect.js:316`, sev 1).
- Impact: a screen-reader user hears "edit text" for the group name; the primary create-group action is not self-describing.
- Fix: associate the headings with inputs (`htmlFor`/`id`) or `aria-labelledby`; `alt=""` on decorative addons.

### H14 - Newcomers cannot learn what a study group is before creating one (sev 2)
- Heuristic 10. Evidence: the list view offers a "new group" button, a study-mode toggle and a list (`StudyGroupSelect.js:296-320`); explanatory copy is limited to the description placeholder (`:836`), which vanishes while typing. No empty-state text was found in the component for "you have no groups yet". Whether this reads clearly is a comprehension question. Needs usability testing (plan task T5). Confidence: read; judgement needs participants.
- Fix: empty state with one-sentence explanation and two clear actions (create, join with a link).

### H15 - Infinite Discover feed with no reachable footer (sev 2)
- Heuristics 6, 10. Evidence: `Home/Sampler.js:56` `MAX_BATCHES = 30` with infinite fetch and an IntersectionObserver sentinel; terminus is a `role="status"` line (`Sampler.js:734`). No footer was found in `_Common/Main.js` or the sidebar config; links to About/Privacy/Terms appear in the sign-up form (`SignUp.js:104,153`) and the menu. Keyboard and screen-reader users cannot reach the end of the page to find them, and the feed keeps growing (up to 30 batches).
- Fix: persistent footer outside the feed, or "More" button after a few batches; confirm menu placement of About/Privacy. Confidence: read; menu check partial.

### H16 - Discover tile headings are flat and sometimes duplicated (sev 1)
- Heuristic 8. Evidence (measured on `/`): outline h3 Reading Plan, h4 ..., h3 Narration, h3 Contents, h3 Facsimiles twice (once as a tile title, once as "Facsimiles · One verse, 4 editions" sibling), h3 History, h3 Commentary. Source: tile components under `Home/tiles/`. Duplicate titles create ambiguity in a heading list. Cosmetic but compounds H1.
- Fix: unique tile titles; add an h2 "Discover" parent once an h1 exists.

### H17 - Unnamed interactive elements; logo alt "logo" (sev 2)
- Heuristics 2, 6. Evidence: measured 7 links/buttons on `/` and 5 on `/home` with no text, `aria-label`, `title` or named image child (heuristic probe; may include elements named by CSS or content-visible text I did not match, so treat count as indicative). Tab stop 2 on `/` is a focusable `IMG` (no name). Desktop header logo uses `alt="logo"` (`_Common/Header.js:57`) rather than the site name; the mobile logo is `alt=""` with visible text beside it (`:120`, fine). The 2026-06-13 pass fixed `image-alt` and `link-name` against axe, so the remainder are probably axe-clean patterns like `title`-less icon anchors in tiles. Confidence: measured (indicative).
- Fix: run the axe sweep (`e2e/adversarial/a11y_axe.js`) on `/` and attach results; set the logo alt to the site name and make it a labelled link home.

### H18 - No route- or app-level error boundary on the first-visit path (sev 3)
- Heuristic 9. Evidence: only tile-level boundaries exist (`Home/tiles/_ds/TileBoundary.js`, one in `MapStoryTile.js`); `_Common/Main.js` has no `ErrorBoundary` (grep: none) around the routed content at `:197-215`; lazy chunks in `FrontDoor/FrontDoor.js:6-7` have no failure fallback beyond the `index.html` main-bundle guard. A render error in Read (the landing view for returning visitors) or a failed lazy chunk blanks the app with no recovery path.
- Reproduction: not run (needs a deliberate fault); mark for the L2 chunk-failure test in the strategy spec. Confidence: read.
- Fix: route-level boundary with "Something went wrong, reload / go to Discover" and retry for chunk failure.

### H19 - Carried from the 2026-06-13 inventory (sev 2, aggregate)
Open per `docs/audits/2026-06-13-a11y-inventory.md` (not re-measured today): `duplicate-id` 51 (react-tooltip portals), `region` 56 (header/study chrome and tooltip portals outside landmarks), `color-contrast` 26 (splash `<sup>`, some study greys), `heading-order` 13. These are tracked by the axe gate in the strategy spec; no new ticket here other than H1 for the heading part.

## What works well (do not undo)
- First-visit decision is explicit, URL stays `/`, Back leaves the site (`FrontDoor/frontDoorView.js`); storage failures degrade to first visit.
- `document.title` is set per chapter and on Discover (`Read/Read.js:292,434`; `Home/Sampler.js:476`); measured titles are present after load.
- A single `<main>` and a named `nav` ("Home sections") exist on Discover; `<html lang="en">` is set.
- `BoundedTile` exposes `aria-expanded` (`Home/tiles/_ds/BoundedTile.js:90`); `StudyGroupSelect` toggles use `role="button"`, `tabIndex`, `aria-expanded` and `activateOnKey` (`:164-229`); the group popover is `role="dialog"` with a close button (`:329-355`); notification dialog closes on Esc (`Header.js:205-208`); `ScripturePopup` has a trap and focus return.
- Reactstrap Alerts carry `role="alert"` so sign-in/up errors are announced.

## Recommended order
1. H11 (verify first: may be sev 4), H2, H1, H10, H9 (shared shell/popup defects, small diffs, high reach).
2. H3, H4, H5, H6 together as one sign-up/sign-in form rework (real form, labels, autocomplete, validation on blur).
3. H13, H18; then the sev 2 items; sev 1 as drive-by.
Each ticket gets an automated check where the strategy spec's L1/L2 layers can hold it; unchecked items stay on the manual protocols.

## Not done / follow-ups
- No real-device, AT or participant run; schedule the screen-reader pass and the 5-6 participant usability round using the new protocols.
- No screenshots were retained. Measurement script was a throwaway in the scratchpad.
