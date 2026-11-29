# Home tiles follow-ups: close-out (2026-11-28)

Closes `docs/plans/2026-10-20-home-tiles-followups.md`. Verified against the code and live prod on
2026-11-28; no prod writes were made.

## Result per part

| Part | Result |
|---|---|
| A. Soak the 2026-10-20 deploy | Held. `prod-smoke.mjs` passed every check on desktop and phone (single column, warm CLS 0.000, Back restore, guest `/home/user`, no page errors). `prod-soak.sh` (24 h): active container healthy, error lines were WordPress scanner probes only. |
| B. Image variants for art, fax, history, source covers | Already live. A deep-scroll of prod `/home` served variants for art (24), fax (27), history (16), source covers (16), matters, people and places, with 0 failures. The only originals still served are `fax/pages`, which have no variants by design. |
| C9. Hardcoded English in tiles | New test `src/views/Home/__tests__/hardcodedStrings.test.js` (46 tile files) passes: no untranslated `aria-label`/`alt`/`title`/JSX text. |
| C10. Tablet and dark mode | `sweep-states.mjs`: 0 findings (CLS 0.000 / 0.016 / 0.000, no page errors, contrast and focus clean). |
| C11. Korean host | Run with `kr.bomtest.test` mapped to localhost: `lang="ko"`, no horizontal overflow, no clipped text on desktop or phone. All 35 map-story label keys exist and are translated. The Latin text left on screen is content (scripture, Matters and History data), not UI chrome. |
| C12. Logged-in branches | Already covered: `ReadingProgressTile.test.js` (collapse, loading reserve, failed fetch, loaded, guest vs signed-in). |

## Close-out checks

- Webapp suite: 265 files, 2,403 passed, 6 skipped. One run reports a vitest worker `onTaskUpdate`
  RPC timeout on a loaded host; no test fails and it is not reproducible per file.
- `verify-back-edges.mjs`: 6/6 on desktop and phone. `verify-back-sweep.mjs phone`: 0 failing of 17
  destination classes. `pagepass.mjs`: CLS cold 0, warm 0.0002 / 0.0009, scroll 0.0034 (all < 0.1).

## Notes

- On the dev server only, a `Unexpected token '<'` page error appears: the Clicky script path has
  no anti-adblock proxy on Vite, so the SPA fallback returns HTML. Prod serves that path through the
  Next front door and shows no page errors.
- Map-story tile (flag `mapStoryTile`, rollout 0): re-checked on 2026-11-28 with `?ff=` on desktop,
  phone and dark; a 20-move story renders without overflow and with legible labels. See the flag
  decision in the session notes; no flag change was made.
