# UX heuristic evaluation template

Evergreen. Copy the "Findings file skeleton" at the bottom into `docs/audits/YYYY-MM-DD-<scope>-heuristic.md` for each pass. Part of the manual (L3) layer of `docs/specs/2026-11-30-ux-test-strategy.md`; the automated layers cover what an assertion can state, this covers judgement.

Related: [screen-reader-checklist.md](screen-reader-checklist.md), [keyboard-journey-checklist.md](keyboard-journey-checklist.md), [usability-test-plan.md](usability-test-plan.md), and the blind-review protocol in [scripts/home-audit/rubric-blind.md](../../scripts/home-audit/rubric-blind.md) (scoring model, P0-P3 checklist, gestalt ratings, reviewer-isolation rules; do not restate it here, use it as-is when a pass needs a reviewer who has not seen prior results).

## When to run one

- Before a release that changes a primary flow (first visit, read, commentary popup, people/places/maps, search, study groups).
- After a redesign of any view, using that view's route as the scope.
- Quarterly on the first-visit flow (the one with the most one-shot visitors).

Use two or more evaluators when possible; one evaluator finds about a third of the problems, three find about two thirds. Evaluators work alone first and merge afterwards.

## House rules (checked in every pass)

Links are black; secondary UI is neutral gray; the accepted accent is gold `#c9a24b`; the blue `#345496` is not house style. Mobile first-class: judge every screen at a phone width (390 px) as well as desktop (1280 px), in light and dark theme.

## The 10 heuristics, adapted

For each, the product-specific questions to ask. Record a finding only when you can name the screen, the element and what happens.

1. **Visibility of system status.** Reading: is the current chapter, verse and reading progress always shown? Infinite chapter loading: is there a visible loading and end-of-text state? Search: is "searching", "no results" and "N results" distinct? Commentary/People popups: does the popup show a loading state rather than an empty box? Study groups/chat: is the connection state (connected, reconnecting, guest) visible, and does a sent message show pending/sent/failed? Sign in: does the button show progress and does failure say why?
2. **Match between system and the real world.** Scripture vocabulary (books, chapters, verses, "Alma 32:21"), reader-friendly names for entities (people, places, matters, history documents) rather than internal ids or table names. Labels come from the dictionary (`label(key)`); a raw key on screen is a defect. Emoji used as icons (for example in forms) count against this when they carry the only label.
3. **User control and freedom.** Can the reader close every popup with Esc and a visible close control, step back from a popup chain (verse -> person -> related verse), undo "leave group", cancel sign-up, and use the browser Back button to return to the same scroll position on Discover and Read?
4. **Consistency and standards.** Same control looks and behaves the same everywhere (close, back, "more", links vs buttons). Compare against sibling views, not against the ideal. Platform conventions: links navigate, buttons act, form fields have visible labels.
5. **Error prevention.** Sign-up validation before submit (password rules shown up front, not after failure), confirmations on destructive group actions (leave, remove member, delete), disabled states that explain themselves, double-submit protection.
6. **Recognition rather than recall.** Does the reader need to remember where a passage was? Are the sections of the site discoverable from the first screen (Discover, Contents, Study, Read, Search)? Are icon-only controls recognisable or labelled on hover/focus and for assistive tech?
7. **Flexibility and efficiency of use.** Shortcuts for repeat readers: resume at last chapter, keyboard navigation, deep links to a verse, search-as-you-type, share links for groups. Do expert paths avoid getting in the way of first-time users?
8. **Aesthetic and minimalist design.** Is the text the hero on the Read page? Tiles on Discover: one clear action each, no competing calls to action. Density on commentary popups; dark mode legibility; no decorative motion that competes with reading.
9. **Help users recognise, diagnose, and recover from errors.** Plain-language messages that say what happened and what to do; an error in a popup or lazy chunk must not blank the page; failed network states offer retry; the sign-in and sign-up messages name the actual problem (wrong password versus network failure versus taken username).
10. **Help and documentation.** First-visit orientation (what is this site, where do I start), an explanation of study groups before the reader commits, a visible route to About/Privacy/Terms, empty states that teach ("no groups yet, here is how to start one").

## Severity scale (0-4, Nielsen)

Rate each finding on impact x frequency x persistence (does the user get past it once learned?). Rate before discussing with other evaluators, then reconcile by discussion; keep the lower and higher rating in the merged finding when evaluators disagree.

| Sev | Meaning | Example in this product |
|---|---|---|
| 0 | Not a usability problem | Reviewer disagrees on taste; no user impact. Record only if it stops recurring arguments. |
| 1 | Cosmetic: fix if time allows | Two slightly different gray values for secondary text; inconsistent capitalisation of a tile title. |
| 2 | Minor: low priority, fix in the normal flow | A tile heading skips a level (h3 to h5) but is still understood; an icon button has a tooltip but no accessible name on one view. |
| 3 | Major: high priority, schedule it | Popup does not return focus to the verse that opened it; sign-up form has no visible labels once placeholders disappear; a keyboard user cannot reach the commentary control. |
| 4 | Catastrophe: fix before release | A reader cannot get past the first screen; sign-in dead-ends; a route crash blanks the whole app; content unreachable by keyboard or screen reader on the main reading flow. |

Map to the blind-review scale in the home-audit rubric: sev 4 = P0, sev 3 = P1, sev 2 = P2, sev 1 = P3. Say which scale a file uses.

## Evidence and reproduction fields

Every finding carries all of:

- **ID**: `H<number>`, stable within the file.
- **Heuristic**: number(s) 1-10.
- **Where**: route, viewport, theme, signed-in state (guest, member). Example: `/` first visit, 390 px, light, guest.
- **Component**: see "Attributing findings" below.
- **Evidence**: `file:line` for desk reviews; for live reviews a screenshot or note path under a gitignored capture folder (never committed), plus the measured value (contrast ratio, target size in px, shift score, number of Tab presses).
- **Reproduction**: numbered steps starting from a clean state (cleared storage, no service worker), expected versus actual.
- **Severity**: 0-4, with a one-line justification (who, how often).
- **Suggested fix**: one or two lines, naming the file to change when known.
- **Confidence**: `verified` (observed), `read` (from code only), or `needs device` (cannot judge without hardware or assistive technology).

Public repo rule: no real user names, messages, emails, group names or recordings in findings. Use synthetic accounts; keep community and message areas out of screenshots entirely.

## Attributing findings to a view or component

1. Start at the route: map the URL to the view under `frontend/webapp/src/views/<View>/` (Home and FrontDoor for `/`, Read for `/read/...`, User for sign in and profile, People/Places/Map/History/Search for their sections).
2. Identify the shared chrome versus the view: header, sidebar, bottom nav, popups and drawers live in `views/_Common/` (Header, Sidebar, BottomNav, PopUp, Commentary, Drawer, SearchPopUp, Study/). A defect that appears on several routes belongs to the shared component; file it once, list the routes.
3. In the browser: inspect the element, read its class name, `grep -rn "className=\"<name>\"" frontend/webapp/src`. Prefer the first match under `views/`.
4. Record `View > Component > element` (for example `Home > Sampler > ReadingPlanTile > CTA link`), plus the owning file and line.
5. One root cause hitting many places is a single cross-cutting finding with an affected list.

## From findings to tickets

1. Merge and de-duplicate findings across evaluators; keep the highest severity with a note.
2. Triage: sev 4 = ticket now and block release; sev 3 = ticket in the next planned cycle; sev 2 = batch into one ticket per component; sev 0-1 = list in the audit file only.
3. Ticket text: title `<View/Component>: <defect>`, body = the finding's Where, Evidence, Reproduction, Suggested fix, a link to the audit file and finding ID, and the automated test that should catch a regression (L1 vitest assertion, L2 route check, or "manual only").
4. Prefer closing a finding with an automated check (see the layer rules in the strategy spec) so the same defect is not found twice; add the test to the same ticket.
5. Re-test: the ticket closes only after the evaluator who found it repeats the reproduction on the fixed build, at the same viewport and theme.
6. Update the audit file with the ticket reference and fix commit, and keep it as the dated record.

## Findings file skeleton

```
# <Scope> heuristic evaluation (<date>)
Evaluator(s), build/commit, method (desk | live), devices, themes, scale used.
## Not judged (and why)
## Summary table: id, sev, heuristic, component, one line
## Findings
### H1 - <title>
- Heuristic / Where / Component / Evidence / Reproduction / Severity / Suggested fix / Confidence
## What works well (so it is not undone)
## Tickets filed
```
