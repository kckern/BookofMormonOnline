# Bundle-size budget

`frontend/webapp/scripts/bundle-budget.mjs` runs in CI right after `npm run build` and compares gzip sizes with `frontend/webapp/bundle-budget.json`.

| Metric | Meaning | Measured 2026-11-30 | Budget |
|---|---|---|---|
| `entryJsGzipKB` | the `main.<hash>.js` entry | 679 KB | 693 KB |
| `initialJsGzipKB` | entry + every chunk `index.html` loads up front | 679 KB | 693 KB |
| `totalJsGzipKB` | all JavaScript incl. lazy route chunks | 1,266 KB | 1,292 KB |
| `totalCssGzipKB` | all CSS | 254 KB | 260 KB |

A build more than **3 %** over any budget fails the step, with the largest chunks listed in the job summary. When growth is intended: `cd frontend/webapp && npm run build && node scripts/bundle-budget.mjs --update`, commit `bundle-budget.json`, and say why in the PR. When the bundle shrinks, run `--update` too so the budget ratchets down.

**Known issue:** the entry chunk (679 KB gzipped) is the entire initial load: everything outside the lazy routes (Home 165 KB, Timeline 104 KB, Vector 86 KB, Analysis 35 KB ... load on demand) is in `main`. Splitting heavy dependencies out of the entry is tracked in ClickUp ("Entry bundle is 679 KB gzipped").
