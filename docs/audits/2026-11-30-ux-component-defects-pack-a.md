# UX component defects found by vitest pack A (overlays and navigation)

Date: 2026-11-30. Source: WP6 of `docs/specs/2026-11-30-ux-test-strategy.md`.
Each defect is guarded by an `it.fails(...)` test marked `// KNOWN DEFECT:`. The suite is green today and goes red when the defect is fixed. Then drop `.fails` from that test.
All tests live under `frontend/webapp/src`. Shared helpers: `src/test-utils/a11y.js` (positive control: `src/test-utils/__tests__/a11y.test.js`).
Severity: 1 = blocks keyboard or screen-reader users from a core task, 2 = serious barrier with a workaround, 3 = moderate, 4 = polish.

Helper `useModalA11y` (`views/_Common/AppModal/useModalA11y.js`) already does role/aria-modal/label, focus-in, Tab trap, Esc and focus return. Where the fix says "adopt useModalA11y", pass `dialogRef` and `onClose`.

| # | Defect | Sev |
|---|---|---|
| D1 | Desktop popups (PopUp/Commentary) are unlabelled, untrapped, focus never returns | 2 |
| D2 | Popup close control is an `<li>`, not a button | 1 |
| D3 | Commentary hijacks Tab to switch commentaries | 2 |
| D4 | Commentary "hide this source" control is a mouse-only div | 3 |
| D5 | Mobile drawer has no dialog semantics, trap, Esc, focus return (and is exposed as `navigation`) | 2 |
| D6 | HistoryDrawer: no dialog semantics, focus, Esc, loading state | 2 |
| D7 | Header notifications: focus not moved in/returned, count not announced | 3 |
| D8 | Theater transport and settings are `<img onClick>` / unlabelled sliders | 1 |
| D9 | Theater settings: Enter closes panel, no focus return, no semantics | 3 |
| D10 | SearchPopUp: no label, no listbox, no active-descendant, div close | 2 |
| D11 | BottomNav and MobileMenu: no nav landmark, no aria-current | 3 |
| D12 | No skip link, `<main>` not focusable | 2 |
| D13 | No route-change announcement or focus move | 2 |
| D14 | FaxVerseModal: no focus-in, trap or focus return | 2 |
| D15 | Facsimile page-navigator sheet: no aria-modal, focus, Esc, focus return; no live page announcement | 3 |
| D16 | HistorySourceCard (role=button) can contain a nested link | 3 |

## D1. Desktop popups: no dialog semantics, no focus trap, no focus return (severity 2)
- Where: `views/_Common/PopUp.js` (shell, e.g. group/people/places popups, `:~540`), `views/_Common/Commentary.js:~357` (`<div id="popUp" tabIndex=0>`). Esc is a window `keyCode===27` listener at `PopUp.js:63-73`.
- User experience: a screen reader announces nothing when a popup opens (no role, no name). Commentary focuses its container, but PopUp does not move focus at all (Tab continues behind the popup). Tab leaves the popup. After Esc or close, focus is lost to `<body>` and keyboard users restart from the top of the page.
- Guards: `PopUp.a11y.test.js` ("exposes role=dialog...", "moves focus inside...", "traps Tab...", "returns focus to the opener after Esc"); `Commentary.a11y.test.js` ("is a labelled modal dialog", "traps Tab...", "closing returns focus to the opener").
- Fix: call `useModalA11y(true, { dialogRef, onClose: closePopUp, label })` in the shared shell; ref the `#popUp` node (DraggableWindow already forwards the ref). Then delete the duplicate Esc listener.

## D2. Popup close is an `<li class="close">x</li>` (severity 1)
- Where: `PopUp.js:~550` (Loading, GroupPopUp, person/place/matter/history variants), `Commentary.js:~275,~284`.
- User experience: the only visible way to dismiss is a list item with a click handler. It has no role, no name and is not in the Tab order. Keyboard users depend on Esc alone. Screen readers read "x".
- Guards: `PopUp.a11y.test.js` ("close control is a focusable button", "has a visible, named close button"); `Commentary.a11y.test.js` ("has a keyboard-reachable, named close button").
- Fix: render `<button type="button" className="close" aria-label={label("close")}>` (keep the class; move the `<li>` to a `<li><button/></li>`). Check `.close` CSS for button resets.

## D3. Commentary turns Tab into "next commentary" (severity 2)
- Where: `Commentary.js:~75-82` (`handleKeyboardListener`, case `'Tab'`), attached via `onKeyDown` on the popup container (`:~365`). It does not call `preventDefault`, so Tab both switches the commentary and moves focus.
- User experience: with 2 or more commentaries, tabbing through the popup silently flips the displayed commentary (WCAG 2.1.2 / 2.4.3 failure). Focus order becomes unpredictable.
- Guard: `Commentary.a11y.test.js` ("Tab does not get hijacked to switch commentary tabs").
- Fix: drop the `'Tab'` case. Keep ArrowLeft/ArrowRight, and make the source tabs real `role=tab` buttons.

## D4. Commentary "hide this source" is a div (severity 3)
- Where: `Commentary.js:~390` (`<div className="commentary_hide_button" onClick>x</div>`), shown on hover only.
- User experience: keyboard and touch-screen-reader users cannot disable a commentary source. It is also unnamed ("x").
- Guard: `Commentary.a11y.test.js` ("the hide-this-source control is a named button").
- Fix: `<button type="button" aria-label={label("disable")}>`, visible on `:focus-visible` too.

## D5. Mobile drawer (react-modern-drawer) has no dialog behaviour (severity 2)
- Where: `views/_Common/Drawer.js:80-88` (`MobileDrawer`; wraps every phone entity popup).
- User experience: the sheet is exposed with `role="navigation"` (react-modern-drawer default), not a dialog. Focus stays on the page behind the 85vw sheet, Tab walks into hidden page content, Esc does nothing, background is not `aria-hidden`/`inert`, and focus is lost on close. Swipe/backdrop click are the only dismissals besides the in-sheet x.
- Guards: `Drawer.a11y.test.js` ("is a labelled modal dialog", "moves focus inside...", "traps Tab...", "Esc closes the drawer and returns focus...", "hides background content...").
- Fix: wrap the drawer content in a div using `useModalA11y` (`dialogRef`, `onClose: close`, label from the entity). Pass `inert` to the app root while open. Override the library role via `aria-modal` + `role="dialog"` on the inner container.

## D6. HistoryDrawer lacks semantics, focus, Esc and a loading state (severity 2)
- Where: `views/_Common/HistoryDrawer.js:34` (root div), `:44` (empty body while loading).
- User experience: no dialog role or name, focus not moved in, Esc ignored (only the two Close buttons work). While the document loads the body is silently blank (no spinner, no `aria-busy`).
- Guards: `HistoryDrawer.a11y.test.js` (4 tests).
- Fix: root `role="dialog" aria-modal="true" aria-label={doc title}` (or rely on D5's wrapper), focus the close button on mount, handle Esc, render `<Spinner/>` with `role="status"` while `doc` is null.

## D7. Header notifications panel (severity 3)
- Where: `views/_Common/Header.js:165-198` (bell), `:200-228` (list; Esc at `:208`), badge `:190`.
- User experience: opening the panel leaves focus on the bell, so the user must Tab past it to reach the items. After Esc, the panel unmounts but nothing re-focuses the bell. The unread badge is `aria-hidden`, so a count that rises while the page is open is never announced (the bell label does include the count on re-read).
- Guards: `HeaderNotifications.a11y.test.js` ("focus moves into the panel...", "Esc returns focus to the bell", "a live region announces changes...").
- Fix: it is a non-modal popover. Do NOT use `useModalA11y`'s trap. Move focus to the first item on open, restore to the bell on close, and add a visually hidden `<span aria-live="polite">` that carries the unread count.

## D8. Theater transport: play/pause, speed, seek and gear are not controls (severity 1)
- Where: `views/Theater/Theater.js:~1546` (play/pause `<img onClick>`), `:~1553` (`div.playbackRateIcon onClick`), `:~1543` (seek `div onClick`, no slider role), `:~1559` (gear `<img onClick>`).
- User experience: a keyboard or screen-reader user cannot start, pause, change speed, seek or open settings. The core feature of the Theater is mouse/touch only. State (playing/paused) is never exposed.
- Guards: `Theater.a11y.test.js` (6 tests in "Theater transport").
- Fix: use `<button type="button" aria-label=... aria-pressed={isPlaying}>` wrappers with the images `alt=""`; give the seek bar `role="slider"` with `aria-valuenow/min/max` and arrow-key handling; give the gear `aria-expanded` and `aria-controls`. Note: the Space key must not scroll the page (`preventDefault` on keydown for the transport button).
- Test support: `Theater.js` gained one line, `export { TheaterProgressBar, PlaybackSettings };`, so the tests can render these without the 1900-line wrapper. No runtime effect.

## D9. Theater settings panel (severity 3)
- Where: `Theater.js:1565-1660` (`PlaybackSettings`; key handler at `:1600`).
- User experience: the three range sliders have no accessible names (labels are sibling divs), so a screen reader announces three unnamed sliders. The panel has no role or label. Enter anywhere in the panel closes it, including Enter on the "background music" switch, so the switch cannot be toggled with Enter. After Esc, focus is not returned to the gear (which is itself unfocusable, D8).
- Guards: `Theater.a11y.test.js` ("each range input has an accessible name", "the panel is exposed as a labelled region", "Esc returns focus to the gear...", "Enter on the music switch does not dismiss the panel").
- Fix: `aria-label`/`<label htmlFor>` for each input; `role="group" aria-label`; close only on Esc (not Enter); restore focus to the gear.

## D10. SearchPopUp (severity 2)
- Where: `views/_Common/SearchPopUp.js` (input `:~108`, close `:~109`, results `:~123`).
- User experience: the input has only a placeholder (no accessible name once typing starts). Results are clickable divs with a visual `.selected` highlight only: no `listbox`/`option` roles, no `aria-activedescendant`, no result count announcement, so a screen-reader user cannot tell results exist or which is selected. The x is a div. After Esc, focus drops to `<body>`. The popup has no landmark/dialog role.
- Guards: `SearchPopUp.a11y.test.js` (7 `it.fails`).
- Fix: `role="search"` on the card, `aria-label` on the input with `role="combobox" aria-expanded aria-controls aria-activedescendant`, `role="listbox"` and `role="option" id` for results, a polite status line with the count, `<button aria-label="Close">`, and restore focus to the opener on close.

## D11. BottomNav and MobileMenu landmarks (severity 3)
- Where: `views/_Common/BottomNav.js:~93` (`<div className="bottom-nav">`, active item only via `.active` class `:~98`), `views/_Common/MobileMenu.js:12` (`<div className="mobilemenu">`).
- User experience: no `<nav>` landmark, so screen-reader users cannot jump to primary navigation on phones, and the current section is not announced (`aria-current` missing).
- Guards: `NavSemantics.a11y.test.js` (3 `it.fails`).
- Fix: `<nav aria-label={label("menu")}>`; `aria-current="page"` on the active `<Link>`.

## D12. No skip link; `<main>` not focusable (severity 2)
- Where: `views/_Common/Main.js:~190-195` (`<main className="main-panel" id="main-panel">`).
- User experience: on every page, keyboard users must tab through the header, sidebar and study bar before reaching content (WCAG 2.4.1).
- Guards: `SkipLink.test.js` ("the first tab stop is a 'skip to content' link targeting <main>", "<main> is programmatically focusable").
- Fix: first child of `.body`: `<a className="skip-link" href="#main-panel">` visually hidden until focused; add `tabIndex={-1}` to `<main>`.

## D13. Route changes are silent and keep stale focus (severity 2)
- Where: `Main.js` (`ScrollToTopOnPageChange` scrolls only, `:~39-60`).
- User experience: after a client-side navigation, screen readers announce nothing and focus stays on the old link (or `<body>`). The user does not know the page changed (WCAG 4.1.3, 2.4.3).
- Guards: `SkipLink.test.js` ("a polite live region announces the new view after a route change", "focus moves to the new view after a route change").
- Fix: a small `RouteAnnouncer` (visually hidden `aria-live="polite"` that writes `document.title` after navigation) and focus `<main>` (skipping the initial load and POP restores).

## D14. FaxVerseModal (severity 2)
- Where: `views/Facsimiles/FaxVerseModal.jsx:36-47` (key handler), `:233` (root has `role="dialog" aria-modal aria-label`, which is correct).
- User experience: the dialog is announced, but focus is never moved into it, Tab is not trapped (it walks the facsimile page behind), and after Esc focus is not returned to the verse that was tapped.
- Guards: `FacsimilePageViewerMobile.a11y.test.js` (FaxVerseModal: "moves focus inside on open", "traps Tab inside the dialog", "Esc returns focus to the opener").
- Fix: adopt `useModalA11y(!!verse, { dialogRef, onClose, label: verse.ref })` (desktop portal node as `dialogRef`).

## D15. Facsimile page-navigator sheet (severity 3)
- Where: `views/Facsimiles/FacsimilePageViewerMobile.js:326` (FAB unmounted while open), `:337` (sheet `role="dialog"` without `aria-modal`).
- User experience: opening the navigator unmounts the button that had focus, so focus is lost to `<body>`; the sheet is not trapped; Esc does nothing; after closing, focus is not restored. Scrolling to another page or switching edition produces no announcement (no `aria-live`).
- Guards: `FacsimilePageViewerMobile.a11y.test.js` ("moves focus into the sheet and marks it aria-modal", "Esc closes the sheet", "closing the sheet returns focus...", "announces the current page via an aria-live region").
- Fix: adopt `useModalA11y` for the sheet; keep the FAB mounted (hidden via CSS) so focus can return; add a visually hidden polite status with the current page label.

## D16. HistorySourceCard can nest a link inside role=button (severity 3)
- Where: `views/History/HistorySourceCard.jsx:~94` (card `role="button" tabIndex=0`) with `Parser(doc.teaser)` / `Parser(doc.citation)` (`:~110-135`).
- User experience: when a teaser or citation contains an `<a>` (axe `nested-interactive`), the link is a second tab stop inside the button and a screen reader flattens/ignores it. Enter on that link also bubbles to the card's open handler.
- Guard: `SourceCard.keyboard.test.js` ("a card whose citation contains a link has no nested interactive").
- Fix: strip/convert anchors inside card teaser/citation (render them as plain text in the card, keep them in the document view), or make the card a real `<a>`/stretched-link pattern.

## Verified OK (guarded by passing tests, no defect)
- `Header.js` notification bell: named, `aria-expanded`, count in the name, Esc closes (`HeaderNotifications.a11y.test.js`).
- `FaxVerseModal`: role, `aria-modal`, name, named close/prev/next, Esc closes (`FacsimilePageViewerMobile.a11y.test.js`).
- `HistorySourceCard`: Tab stop, Enter/Space open once, breadcrumb and `DocumentContext` are labelled navs with link Next/Previous.
- `TileCTA` / `ExpandableText`: real buttons and links, Enter/Space, `aria-expanded`; no tile source places `onClick` on a non-interactive element without a role (`TileKeyboard.test.js` static scan, with a positive control).
- `PopUp.js` Esc closes the popup (real key event).

## Notes for whoever fixes these
- Each `it.fails` test is meant to be flipped by removing `.fails`. If a test then fails for a different reason, fix the test, never weaken the assertion.
- "Returns focus" tests first require focus to have moved inside the overlay. Otherwise they pass vacuously because focus never left the opener.
- Sev 1 items (D2, D8) are the core-task blockers; D1/D5/D6/D12/D13 are the broadest.
