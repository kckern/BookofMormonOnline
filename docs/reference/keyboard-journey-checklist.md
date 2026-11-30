# Keyboard journey checklist (manual)

Evergreen. The manual counterpart of the automated keyboard sweep (see `docs/specs/2026-11-30-ux-test-strategy.md`, L2 "keyboard reachability + focus visibility sweep" and keyboard journeys). Automation proves reachability and that focus lands somewhere visible; a person judges whether the order makes sense, whether the focus ring can be seen on this background, and whether it feels right. Pair with [screen-reader-checklist.md](screen-reader-checklist.md); findings use [ux-evaluation-template.md](ux-evaluation-template.md).

## Setup

- Desktop Chrome and Firefox, then Safari (macOS). Window 1280 px wide, then 390 px (device emulation is fine for order; real hardware keyboard on a tablet for the rest).
- Fresh profile or cleared site data, service worker unregistered, signed out for first-visit routes; a throwaway test account for group routes.
- Unplug or ignore the mouse. Do not click into the page to start: press Tab from the address bar so you see the true first stop.
- Safari needs Option+Tab to reach links and controls unless "Press Tab to highlight each item" is enabled; note which setting you used.
- Test both themes (light, dark) for focus visibility.

Keys: Tab / Shift+Tab (move), Enter (links, buttons), Space (buttons, checkboxes, scroll), Esc (close), arrows (within tabs, menus, radio groups, sliders), Home/End (lists, sliders).

## Global checks (every route)

| # | Check | Pass criteria |
|---|---|---|
| G1 | Skip link | First Tab stop is a "Skip to main content" link that becomes visible and moves focus into main content. (Known gap: none exists today.) |
| G2 | Order | Tab order follows the visual and reading order; no jumping across the page; no positive `tabindex` surprises. |
| G3 | Focus visible | Every stop shows a ring with at least 3:1 contrast against its background in both themes; nothing relies on browser default being invisible against the image or gold accent. |
| G4 | No traps | You can always Tab and Shift+Tab out of everything, except inside an open modal where Tab wraps and Esc exits. |
| G5 | Esc | Esc closes the topmost overlay only, and focus returns to the control that opened it (not to the page top). |
| G6 | Enter/Space | Links activate on Enter only; buttons on Enter and Space; Space on a button never scrolls the page; custom `role="button"` elements honour both. |
| G7 | Offscreen focus | Focus never lands on an invisible or clipped element; focused item is scrolled into view and not hidden under the fixed header or bottom nav. |
| G8 | Dead stops | No stop that does nothing (decorative image, empty link, duplicate stop for the same target). |
| G9 | Count | Note the Tab count to reach the main content from the top; more than ~15 without a skip link is a finding. |
| G10 | Pointer-only features | Anything done by hover, drag or long-press (tooltips, draggable windows, map gestures) has a keyboard path. |

## Routes

For each route record: Tab order (first 15 stops), any G-check failures, and notes. Expected behaviour below is what to confirm.

### Discover `/` (first visit) and `/home`
Order: header (progress, preferences), sidebar/search, primary nav (Discover, Contents, Study, Read, ...), then tiles top to bottom in the order they read. Expected: each tile has one clear first stop (its title/CTA link); "Read more / Show less" toggles are buttons that report expanded state; entity links inside text open the entity popup on Enter; infinite scroll does not move focus; Back from a tile returns to the same tile with focus near it.

### Read `/read/<chapter>`
Order: header, chapter previous/next buttons, chapter navigation, then verses and inline controls (people, places, notes, commentary counters). Expected: Previous/Next work with Enter and Space and keep focus on the control or move it to the new chapter heading; a verse-level control opens commentary or a popup; Esc closes and returns focus to that exact control; loading the next chapter at the bottom does not steal focus and is reachable by keyboard (button, not scroll only). Disabled previous/next buttons are skipped or announced as unavailable.

### Commentary and People/Places popups (opened from Read)
Expected: focus moves into the popup on open; Tab cycles inside; Esc closes; focus returns to the opener; a popup opened from inside a popup unwinds one level per Esc; the Close control is reachable and visible.

### Search
Expected: a documented shortcut or the visible search control reaches the input; typing then Enter submits; arrow keys or Tab move through results; Enter opens a result; Esc clears or closes the search popup and returns focus; "no results" state is reachable and readable.

### People, Places, Map
Expected: list filters and sort controls are operable; result cards are links or buttons; the map has a keyboard alternative (list or buttons) for the same content, or the limitation is recorded; sliders respond to arrows and Home/End.

### History documents
Expected: list to document and back with Enter and Back; document viewer controls (page, zoom, close) reachable; a close/back control exists and has a name.

### Sign in and sign up (User)
Expected: Tab order username, password, Sign in, Sign up, forgot links, social providers; Enter in the password field submits; every field has a visible label and an accessible name (not placeholder only); validation errors appear next to the field and are reachable; submit does not depend on mouse hover; the Cancel control exists; social sign-in buttons are reachable and named.

### Study groups (signed in, test account, synthetic data only)
Expected: open the group list from the bar with Enter or Space; create-group form reachable, fields labelled, Save works from the keyboard; group menu ("group options") opens, arrows or Tab move, Esc closes and returns focus; chat input reachable, Enter sends, a way to leave the input exists; unread or new-message UI is reachable.

### Header notifications, mobile menu, drawers, bottom nav
Expected: bell opens a dialog with focus inside and Esc closes it; mobile menu and drawers behave as dialogs (focus in, trap, Esc, focus return); bottom nav is reachable in sequence and indicates the current item.

## Results table

Copy per pass. One row per route per browser.

| Route | Browser | Theme | Viewport | G1-G10 failures | Tab count to main | Notes / finding id |
|---|---|---|---|---|---|---|
| | | | | | | |

Sign-off: evaluator, date, build/commit, devices. Findings are written up with severity per [ux-evaluation-template.md](ux-evaluation-template.md); promote any repeatable defect to an automated check.
