# ux/

Hermetic UX test harness for `frontend/webapp` (spec: `docs/specs/2026-11-30-ux-test-strategy.md`).
Full guide: `docs/reference/ux-harness.md`. Needs Node >= 22.18 (runs erasable `.ts` natively).

```
cd ux && npm ci                                     # Playwright 1.60 (matches the chromium on the dev host)
npx playwright install chromium                     # only if ~/.cache/ms-playwright lacks chromium-1223
npm run ux -- --check smoke,layout --tag pr         # fixture mode: vite preview :8299 + fixtures, ZERO network
npm run ux -- --mode live --base http://localhost:8201 --check smoke   # dev host, live backend
npm run ux:record -- --routes all --truncate 40     # re-record fixtures (dev host)
npm run ux:lint                                     # fixture privacy/size, routes table, quarantine, baselines
```

Fixture mode needs a built webapp: `cd frontend/webapp && npm run build`.

| Exit | Meaning |
|---|---|
| 0 | all gates pass (warns allowed) |
| 1 | a gate failed (regression vs threshold/baseline) |
| 2 | infra: fixture miss, unmocked request, preview down, ready timeout |
| 3 | lint: privacy scrub hit, fixture too large, expired quarantine, routes table incomplete |

Output: `report/ux-report.json`, `report/report.md` (gitignored; appended to `$GITHUB_STEP_SUMMARY` in CI).
