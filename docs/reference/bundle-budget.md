# Bundle-size budget

`frontend/webapp/scripts/bundle-budget.mjs` runs in CI right after `npm run build` and compares gzip sizes with `frontend/webapp/bundle-budget.json`.

| Metric | Meaning | 2026-11-30 (before split) | 2026-11-30 (after split) | Budget |
|---|---|---|---|---|
| `entryJsGzipKB` | the `main.<hash>.js` entry | 682 KB | 335 KB | 343 KB |
| `initialJsGzipKB` | entry + every chunk `index.html` loads up front | 682 KB | 335 KB | 343 KB |
| `totalJsGzipKB` | all JavaScript incl. lazy route chunks | 1,275 KB | 1,275 KB | 1,301 KB |
| `totalCssGzipKB` | all CSS | 257 KB | 257 KB | 262 KB |

A build more than **3 %** over any budget fails the step, with the largest chunks listed in the job summary. When growth is intended: `cd frontend/webapp && npm run build && node scripts/bundle-budget.mjs --update`, commit `bundle-budget.json`, and say why in the PR. When the bundle shrinks, run `--update` too so the budget ratchets down. To measure a build emitted somewhere other than `build/` (so a running server's `build/` is left alone): `npx vite build --outDir /tmp/x && BUNDLE_BUILD_DIR=/tmp/x node scripts/bundle-budget.mjs`.

## Entry chunk split (ClickUp 14ymvzx7y60)

Before, `main` was 682 KB gzipped and was the whole initial load. The app shell statically imported the popup bodies, the study hall and the community feed, and `models/Utils.js` (imported by nearly everything) pulled in scripture-guide, DOMPurify and the Narration scripture panel for its message renderer. Every visitor downloaded the rich-text editor, an HTML parser, the cropper, a lightbox and a QR-code renderer on first load.

What changed:

| Change | What leaves the entry |
|---|---|
| `Main.js` mounts `PopUp` lazily, and only after the first popup opens (`setPopDocTitle` moved to `popDocTitle.js` so `appController` no longer imports `PopUp.js`) | popup/drawer bodies, Study comments, StudyChat + quill, node-html-parser (css-select, he), react-markdown, Community/Feed, Victory, HistoryBody |
| `formatText` / `ParseMessage` / `sanitizeUserText` moved from `Utils.js` to `models/messageRendering.js` | scripture-guide's reference detector path from Utils, DOMPurify, Narration + yet-another-react-lightbox |
| `moment/locale/{ko,fr}` → `moment/dist/locale/{ko,fr}` | a second, CommonJS copy of moment (the locales `require("../moment")`; they also registered on that copy, so ko/fr relative times never applied) |
| `StudyGroupBar` lazy-loads `StudyHall` (only rendered in the open drawer) | the study hall |
| `PictureWithOverlay` lazy-loads `ImageChanger` | cropperjs / react-cropper |
| `AppModal` lazy-loads its two dialogs; `StudyGroupSelect` lazy-loads `SweetAlert` | react-bootstrap-sweetalert, react-qr-code |

Shell-level lazies use `src/utils/lazyOptional.js`: a chunk that fails to load (stale tab after a deploy) renders nothing instead of unmounting the app, since these sit outside `RouteErrorBoundary`.

**CSS is unchanged.** Several of the moved modules' stylesheets leak global rules other pages depend on (`Home.css`'s `.divImg` on Contents/Facsimiles, `SignIn.css`'s `.btn.disabled` on Read, `TextContent.css`'s `.card .scripture` on Search, ...). `src/views/_Common/globalStyleOrder.js`, imported from `App.js` right after the theme sheets, imports those sheets in their original order, so the entry stylesheet is the same rules in the same cascade order as before (verified by diffing the built `static/css/index.*.css`). If you move a stylesheet import, re-check that diff.

Measured on a local production build (`serve -s` behind a proxy to the dev backend), JavaScript transferred on a fresh load: `/read/1-nephi/1` 667 → 366 KB, `/history` 667 → 338 KB, `/study` 667 → 338 KB, `/map` 667 → 538 KB (the Map route chunk now carries its own share of the shared study code). `/` (first visit → Discover) went 873 → 794 KB: the Home chunk statically imports Community, which now arrives as its own chunks instead of inside `main`; lazy-loading Community/User inside `Home.js` is the next step there.

### Top 25 contributors to `main`, before (gzip, each measured on its own; from source maps)

| KB | Module |
|---|---|
| 64.2 | react-dom |
| 56.1 | scripture-guide |
| 42.2 | css-select (via node-html-parser) |
| 39.7 | moment (two copies) |
| 34.6 | quill |
| 29.9 | he (via node-html-parser) |
| 19.3 | axios |
| 14.6 | react-tooltip |
| 13.9 | react-router |
| 13.1 | reactstrap |
| 12.1 | cropperjs |
| 11.1 | dompurify |
| 10.9 | yet-another-react-lightbox |
| 8.7 | react-bootstrap-sweetalert |
| 7.6 | node-html-parser |
| 7.6 | qrcode-generator |
| 7.5 | @popperjs/core |
| 7.1 | src/views/_Common/Study/StudyChat.js |
| 6.8 | src/models/MessengerController.js |
| 6.7 | src/models/GraphQLQueries.js |
| 6.7 | rctx-contextmenu |
| 6.6 | lodash-es |
| 6.6 | micromark-core-commonmark (react-markdown) |
| 6.1 | engine.io-client |
| 6.0 | parchment (quill) |

### Top 25 after

| KB | Module |
|---|---|
| 63.7 | react-dom |
| 56.1 | scripture-guide |
| 20.4 | moment (one copy) |
| 19.3 | axios |
| 14.5 | react-tooltip |
| 13.9 | react-router |
| 9.5 | reactstrap |
| 7.5 | @popperjs/core |
| 6.7 | src/models/GraphQLQueries.js |
| 6.7 | src/models/MessengerController.js |
| 6.1 | engine.io-client |
| 5.4 | react-toastify |
| 5.2 | moment-duration-format |
| 5.0 | src/views/_Common/Study/StudyGroupBar.js |
| 4.3 | src/views/_Common/Study/StudyGroupSelect.js |
| 4.1 | react-property (html-react-parser) |
| 3.9 | socket.io-client |
| 3.8 | src/models/appController.js |
| 3.7 | html-react-parser |
| 3.5 | src/views/_Common/ScriptureExcerpt.js |
| 3.3 | js-md5 |
| 3.3 | src/models/Utils.js |
| 3.2 | react |
| 3.2 | src/views/_Common/Sidebar.js |
| 2.9 | html-dom-parser |

### What is still in `main`, and why

- **scripture-guide (56 KB)**: reached through `ScripturePopup` → `ScriptureExcerpt` (`canonical`, `readPath`) and `utils/scriptureUtils.js`. `openScripture()` canonicalises synchronously and the popup must be listening before the first click, so moving it needs the popup split into an eager listener and a lazy body. Largest remaining candidate.
- **moment + moment-duration-format (26 KB)**: used at module load by `StudyGroupBar` / `StudyGroupSelect`, which render in the header.
- **socket.io-client / MessengerController (~17 KB)**: the messenger context is created at startup.

Method: `vite build --sourcemap` into a scratch directory, attribute each generated byte to its source via the source map, gzip each module's bytes on its own. A Rollup plugin added only for the analysis (not committed) dumped the static import graph to find which import edge pulls each package into the entry.
