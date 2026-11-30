# Usability test plan (moderated, think-aloud)

Evergreen plan; each round copies the "Findings template" into `docs/audits/YYYY-MM-DD-usability-round-N.md`. Manual (L3) layer of `docs/specs/2026-11-30-ux-test-strategy.md`. Related: [ux-evaluation-template.md](ux-evaluation-template.md), [screen-reader-checklist.md](screen-reader-checklist.md), [keyboard-journey-checklist.md](keyboard-journey-checklist.md).

## Goals

1. Can a first-time visitor who is interested in scripture study find a passage, start reading, and understand what else the site offers, without help?
2. Do the commentary and people/places popups feel helpful rather than confusing?
3. Can a visitor find, understand and join or create a study group, and sign up when it is asked of them?
4. Where do people hesitate, mis-click or abandon? (qualitative, the main yield)

Out of scope: performance, visual polish comparisons, anything judged by an assertion (automated layers).

## Participants

- 5 to 6 participants per round (5 finds most problems; a sixth covers a spare for no-shows). Run a second round after fixes rather than a bigger first one.
- Recruitment criteria (mix, not all one profile):
  - 2 with prior scripture-study habits who have not used this site
  - 2 casual or new readers (curious, light study)
  - 1 uses a phone as the main device
  - 1 assistive-technology user (screen reader or keyboard only) where possible, run with the matching checklist instead of or in addition to the moderated session
- Exclude: people who built or contributed to the site, and anyone who has seen the new first-visit flow.
- Recruit through personal networks or an open call; do not recruit from the site's real user or group lists, and never use real user data to find people.
- Incentive: a gift card or equivalent, decided and offered before the session.

## Consent and privacy (public-repo rules)

- Obtain verbal or written consent before the session: purpose, voluntary, can stop at any time, what is recorded, who sees it, how long it is kept. Store consent forms outside the repo.
- Participants are labelled P1, P2... only. No names, emails, phone numbers, faces, voices, employers or other identifying detail in any file in this repository.
- Recordings (screen, audio) are optional, with explicit consent, stored outside the repo in access-controlled storage, and deleted after the round's findings are written (default 90 days at most). **No recordings, screenshots of participants, transcripts or session notes with identifying detail are ever committed.**
- Participants use a throwaway test account and synthetic study group provided by the team. They never enter real credentials, real email or real messages; on sign-up tasks supply a test email alias. Never capture community or message areas, even synthetic ones, in committed artifacts.
- The committed findings file contains only de-identified, aggregated results and short paraphrased quotes that carry no identifying information.
- Test on a dev or staging build, signed out by default, fresh browser profile, service worker cleared.

## Setup

- Moderator plus a note taker (can be the same person if recording). Quiet room or video call with screen share; participant's own device where possible (record device class, not model).
- Test build fixed for the round (record commit). Clear storage between participants. Prepare two prepared test accounts (one empty, one with a synthetic group).
- Facilitator materials: this plan, task cards, timer, SUS form.

## Moderator script

1. **Welcome (2 min).** "Thanks for helping. We are testing the website, not you; there are no wrong answers. Please think aloud: say what you are looking at, what you expect, and what confuses you. I may not answer questions during tasks because I want to see what you would do alone. You can stop any time."
2. **Consent and recording (2 min).** Read the consent text, get a yes/no on each recording, start recordings only after yes.
3. **Background questions (3 min).** How often do you study scripture; on what devices; what tools do you use today. (No identifying detail noted.)
4. **Warm-up (1 min).** "Here is the site's address. Look at it for a moment and tell me what you think it is for and what you would do first." (First impression; do not help.)
5. **Tasks (30-35 min).** Read each task card aloud; hand over the card. Start the timer on "go". Do not lead; if stuck for the time limit, prompt once ("What would you try next?"), then record assisted success and move on. Neutral probes only: "What are you thinking?", "What did you expect to happen?".
6. **Post-task rating.** After each task: Single Ease Question (SEQ), "Overall, this task was: 1 very difficult ... 7 very easy".
7. **Debrief (5 min).** What was easiest, hardest, what would you change; would you come back; anything missing.
8. **SUS (3 min).** Ten-item System Usability Scale, 1-5 scale; score = ((sum of odd items - 5) + (25 - sum of even items)) x 2.5.
9. **Close (1 min).** Thank, incentive, explain deletion of recordings, answer questions.

## Tasks, success criteria, time targets

Tasks start from the first-visit state (fresh profile, signed out) unless stated. Time limit per task is twice the target; at the limit, the moderator moves on.

| # | Task card (participant sees) | Success criterion | Target | Limit |
|---|---|---|---|---|
| T1 | "You are curious about this site. Find and start reading the first chapter of the Book of Mormon." | Reaches 1 Nephi 1 and scrolls to read it without help. | 45 s | 90 s |
| T2 | "You want to read Alma 32:21. Find that verse." | Verse 21 of Alma 32 visible and identified by the participant. | 60 s | 120 s |
| T3 | "While reading, find out more about a person mentioned in the text." | Opens a people popup (or equivalent) and reads at least one fact; closes it and is back in the text. | 45 s | 90 s |
| T4 | "Find out what commentary there is on a verse of your choice." | Opens commentary and states what it contains. | 60 s | 120 s |
| T5 | "You heard this site has a place to study with others. Find out how and join or start a group." | Reaches the group list or create form and, with the test account, creates or joins the synthetic group; understands what a group is. | 120 s | 240 s |
| T6 | "Create an account." (signed out; test email alias provided) | Account created or the participant correctly reaches a valid submit with no unrecoverable error. | 90 s | 180 s |

Optional T7 (if time): "Find a place mentioned in the book on a map" and "Switch to dark mode."

Success levels: **S** success unaided, **A** success after one prompt or detour, **F** failure/abandon. Log errors (wrong click, backtrack, wrong page, dead end, mis-typed field) with the screen and element.

## Metrics

| Metric | How | Target for a healthy flow |
|---|---|---|
| Task success | S, A, F counts per task | T1-T4 at least 5 of 6 S; no F on T1 |
| Time on task | Seconds, successful attempts only | median within target |
| Errors | Count per task, categorised | median at most 1 per task |
| SEQ per task | 1-7 | mean 5.5 or more |
| SUS | 0-100, per participant, mean | 68 is average; 80 is good |
| Qualitative | issues, quotes (de-identified), severity | every sev 3-4 issue ticketed |

With 5-6 participants report counts, not percentages with confidence claims, and do not generalise beyond the profile mix.

## Findings template

```
# Usability round N (<date>)
Build/commit, participants (count, mix only), devices, moderator/note taker.
## Results table: task x P1..Pn (S/A/F, time, errors, SEQ)
## SUS scores (per participant, mean)
## Issues
### U1 - <title>
- Task, severity 0-4 (scale in ux-evaluation-template.md), participants affected (n of N),
  observation (what happened, de-identified), paraphrased quote, component/view
  (see attribution in the template), suggested fix, ticket.
## Positive findings
## Recommendations and next round
```

## Pilot protocol

1. Run the complete session with 1 colleague unfamiliar with the changes, using the real timing, script, build and recording setup.
2. Check: task cards are understood without moderator help; time limits realistic; the test account and synthetic group work and are reset; consent text accurate; recording and deletion process works; the SUS form is clear.
3. Fix the script and tasks; discard the pilot data (it is not a participant). Re-pilot if the tasks changed materially.
4. Freeze the build commit for the round.
5. After the round: write findings the same day, ticket sev 3-4, delete recordings per the retention rule, and plan round N+1 after fixes ship.
