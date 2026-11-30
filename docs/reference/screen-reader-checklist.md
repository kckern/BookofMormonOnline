# Screen-reader checklist (manual protocol)

Evergreen. Run per release that touches a primary flow, and at least quarterly. Part of the manual (L3) layer in `docs/specs/2026-11-30-ux-test-strategy.md`. Automated axe runs find missing names and roles; they cannot tell you whether the experience makes sense when spoken. Record findings per [ux-evaluation-template.md](ux-evaluation-template.md); pair with [keyboard-journey-checklist.md](keyboard-journey-checklist.md).

## Combinations to cover

| Platform | Screen reader | Browser | Priority |
|---|---|---|---|
| Windows 11 | NVDA (current release) | Firefox (current) | required |
| Windows 11 | NVDA | Chrome | required |
| macOS (current) | VoiceOver | Safari | required |
| iOS (current) | VoiceOver | Safari | required for flows 1 and 3, smoke for the rest |
| Android | TalkBack | Chrome | optional |

A desk review or emulator cannot replace these: speech output, virtual cursor behaviour and touch exploration differ by combination. If only one combination is available, run NVDA+Firefox and say so in the results.

## Setup

- Fresh browser profile, service worker unregistered, signed out (flows 1-4), a throwaway test account for flow 5. Never use a real account; never record or commit audio, video or transcripts containing real user data.
- Dev build on `localhost`, or a staging build. Do not test against production accounts.
- NVDA: speech viewer on (Tools > Speech viewer) so announcements can be copied as text. Browse mode for reading, Tab for controls. Useful keys: H next heading, D next landmark, K next link, B next button, F next form field, T next table, Insert+F7 elements list, Insert+Space toggles browse/focus mode.
- VoiceOver macOS: VO = Control+Option. VO+U rotor (headings, landmarks, links, form controls), VO+Right/Left read, VO+Space activate, VO+Shift+Down/Up enter/leave groups. Enable "Press Tab to highlight each item" in Safari if you use Tab.
- VoiceOver iOS: rotor (two-finger twist) for headings/landmarks/links; swipe right/left to move; double tap to activate; two-finger scrub to dismiss (Escape).
- Test with display zoom at default and, once, with 200% zoom.

## Global checks (all flows)

| # | Check | Expected |
|---|---|---|
| S1 | Page title | Announced on load and describes the page ("1 Nephi 1 - Book of Mormon Online" style); changes on route change. |
| S2 | Landmarks | Landmark list contains one `main`, a `banner`/header, and `navigation` regions with distinct names ("Home sections", "Breadcrumb"). Content not inside any landmark is a finding. |
| S3 | Skip link | First Tab stop is "Skip to main content". (Known gap: none exists today.) |
| S4 | Heading order | Exactly one level 1; levels descend without skipping; headings reflect page structure. Record the full list (D: NVDA elements list, VO rotor). |
| S5 | Names | Every button and link has a meaningful name; icon-only controls announce purpose, not "button" or a filename; images are decorative (silent) or described. |
| S6 | State | Toggles, expanders and tabs announce state ("expanded", "collapsed", "selected", "pressed", "current page"). |
| S7 | Live regions | Loading, new chapter appended, search results count, errors and new chat messages are announced once, politely, without stealing focus; nothing important changes silently. |
| S8 | Focus on route change | After in-app navigation, focus or the reading position goes somewhere sensible (page heading or main), not lost on the removed element. |
| S9 | Popups | See each popup step: role, name, focus in, trap, Esc, focus return. |
| S10 | Language | Text announced in the correct language; no letter-by-letter spelling of text in other locales. |

## Flow 1 - Read a chapter

Route: `/` (first visit may show Discover; use the Read entry) then a chapter such as `/read/1.nephi.1`.

| Step | Action | Expected announcement / behaviour |
|---|---|---|
| 1.1 | Load the page | Title announced with the chapter name. Landmarks present. |
| 1.2 | Jump to main (S3 or landmark key) | Lands at the start of the reading area. |
| 1.3 | Heading navigation | Chapter title is the primary heading, followed by section headings in order (no skipped levels); record the actual levels. |
| 1.4 | Previous/Next chapter controls | Announced as buttons with the target chapter ("Previous chapter: ..." or the chapter reference), disabled ones announced "unavailable"/"dimmed". |
| 1.5 | Read verse by verse | Verse numbers are announced distinctly from text (not "1 In the beginning..." run together) or are exposed as labelled elements. |
| 1.6 | Inline verse tools (people, places, notes, commentary counters) | Each control names what it opens and the count ("People, 3"), not an image filename. |
| 1.7 | Reach the end, load next chapter | Loading state announced; new chapter heading announced or reachable; focus not stolen. |
| 1.8 | Theme switch (user preferences) | The control announces its state; contrast not testable by SR (use the contrast checks in the heuristic template). |

## Flow 2 - Open a People popup

Route: a chapter with a linked person name, or the People section.

| Step | Action | Expected |
|---|---|---|
| 2.1 | Find a person link in the text | Announced as a link with the person's name (and "opens popup" if the pattern has that hint). |
| 2.2 | Activate it | A dialog opens; announced as "dialog" with a name (the person); focus moves into the dialog (to its heading or first control). |
| 2.3 | Read the content | Heading structure inside the dialog; identifying fields (relations, references) read as lists or label-value pairs; images have alt text or are decorative. |
| 2.4 | Tab / Shift+Tab | Focus stays inside the dialog (wraps). |
| 2.5 | Follow a link inside the popup to a related verse or person | Either popup updates and the change is announced, or a new level opens and Esc unwinds one level. |
| 2.6 | Esc or Close | Dialog closes; the page behind is no longer inert; focus returns to the person link that opened it. |
| 2.7 | Background | While open, the page behind is not reachable in browse mode (`aria-modal` or inert). |

## Flow 3 - Search

Route: the search control in the sidebar/header, or `/search`.

| Step | Action | Expected |
|---|---|---|
| 3.1 | Find the search box | Announced as "Search, edit" with a label (placeholder is not a name). |
| 3.2 | Type a query, Enter | Results announced: count or "N results" in a live region; focus placement defined (stays in input or moves to results heading). |
| 3.3 | Move through results | Each result is a link whose name includes reference and context, not just "link". Heading or list structure present. |
| 3.4 | Activate a result | Navigates to the passage; title and focus update (S1, S8). |
| 3.5 | No results | A clear "no results" message announced. |
| 3.6 | Error or offline | Announced with a way to retry. |
| 3.7 | Close (popup variant) | Esc closes; focus returns to the search control. |

## Flow 4 - Open a History document

Route: the History section (when its flag is on) and one document.

| Step | Action | Expected |
|---|---|---|
| 4.1 | Land on the History index | Heading and list/grid structure; each entry link names the document and date. |
| 4.2 | Open a document | Page title and main heading announce the document; breadcrumb is a named navigation landmark with "current page". |
| 4.3 | Reading the body | Headings in order; quoted text and attributions distinguishable; images/scans have alt text or a text equivalent (a facsimile with no transcript is a finding). |
| 4.4 | Viewer controls (page, zoom, close) | Named buttons; state changes announced. |
| 4.5 | Back to the index | Focus returns to the entry that opened the document or to the page heading. |

## Flow 5 - Post in a study group (test account only, synthetic data)

Route: Study > group list > a throwaway test group you created for the pass.

| Step | Action | Expected |
|---|---|---|
| 5.1 | Open the group list from the study bar | Control announced as "Study groups, button, collapsed"; after activation "expanded"; list is a labelled dialog or menu; focus enters it. |
| 5.2 | Create a group (form) | Each field has a spoken label (not placeholder only); required and error states announced; Save announces result. |
| 5.3 | Enter a group | Group name and member count announced; state change announced. |
| 5.4 | Reach the message input | Announced "Message, edit" or equivalent with a label. |
| 5.5 | Type and send (Enter or Send button) | Send button has a name; sent message appears and is announced once in a polite live region, or is reachable by moving to the log. |
| 5.6 | Receive a message (second synthetic user or bot) | New message announced politely without stealing focus; not announced twice. |
| 5.7 | Message list structure | Messages navigable as a list or articles with author and time. |
| 5.8 | Group options menu | Button named "Group options"; menu opens, arrows or Tab move, Esc closes and returns focus. |
| 5.9 | Leave and delete the test group | Confirmation dialog announced with focus inside; result announced. |

Do not capture community or message areas for the record; note defects as text only.

## Results table

Copy per pass; one row per step failure or note, plus a summary row per flow.

| Combination | Flow | Step | Expected | Actual (verbatim announcement) | Severity 0-4 | Finding id |
|---|---|---|---|---|---|---|
| NVDA+Firefox | 1 | 1.3 | | | | |

Sign-off: tester, date, OS/browser/SR versions, build/commit. Severity per [ux-evaluation-template.md](ux-evaluation-template.md); every sev 3-4 gets a ticket and, where possible, a component test (focus, name, role) so axe or vitest catches the regression.
