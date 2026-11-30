# UX component defects found by WP7 (pack B)

Date: 2026-11-30. Each defect is guarded by an `it.fails(...)` test marked `// KNOWN DEFECT:`; the suite stays green
and the test flips red ("expected to fail but passed") the moment the defect is fixed — then drop `.fails`.
Severity: 1 = blocker/data loss, 2 = broken flow for some users, 3 = degraded UX/a11y, 4 = polish.

| # | Defect | file:line | User-visible effect | Guarding test | Suggested fix | Sev |
|---|---|---|---|---|---|---|
| 1 | No route-level error boundary | `frontend/webapp/src/views/_Common/Main.js:217` (Suspense only) | Any render throw in a route blanks the whole app; no recovery UI | `views/_Common/__tests__/errorResilience.ux.test.js` "Main.js wraps the routed content in an error boundary" | Add `RouteErrorBoundary` (message + Reload button, reset on route change) around `<Suspense>` | 2 |
| 2 | No lazy-chunk failure handling (`vite:preloadError`) | `Main.js:217`, `src/index.js` | After a deploy a stale tab 404s a route chunk: blank/stuck page, no reload | same file, "a vite:preloadError handler reloads once" | `window.addEventListener('vite:preloadError', ...)` reload once (sessionStorage flag) else show boundary UI | 2 |
| 3 | People/Places fetch inside render body | `views/People/People.js:66`, `views/Places/Places.js:58` | Duplicate requests (2 under StrictMode, more per re-render while pending) | `People.states.test.js`, `Places.states.test.js` "issues a single fetch…" | Move to `useEffect` with cancel flag | 3 |
| 4 | People/Places: no `.catch` — rejected fetch = endless spinner + unhandled rejection, no retry | `People.js:66`, `Places.js:58` | Spinner forever on network error | "rejected fetch shows an error notice with a retry button" (both) | Catch, set error state, render `role="alert"` + Retry | 2 |
| 5 | People: 45 s timeout (`{error}`) leaves list unset | `People.js:66-68` (+ `BoMOnlineAPI.js` returns `{error}`) | Spinner forever after timeout | "timeout ({error}) shows an error notice…" | Treat `result.error`/missing list as error state | 2 |
| 6 | People/Places: empty list renders blank grid | `People.js:148`, `Places.js:152` | Blank area, no copy or next action | "empty result renders explicit empty-state copy" (both) | Render empty-state text + clear-filters action | 4 |
| 7 | Search: stale response overwrites newer results (no cancel guard) | `views/Search/Search.js:90` | Fast typing/navigation shows results for the OLD query | `Search.states.test.js` "a stale response…" | `let cancelled=false` in effect, ignore in `.then`, cleanup sets it | 2 |
| 8 | Search: no `.catch` — rejection leaves loader forever | `Search.js:90` | Endless loader, no retry | "a rejected request shows an error notice with retry" | catch → error state with retry | 2 |
| 9 | Search: timeout shown as "No results for X" | `Search.js:~97` | User told nothing matched when the request failed | "a timed-out request is reported as an error" | Branch on `r?.error` before the no-results branch | 3 |
| 10 | SignIn controls have no programmatic label (placeholder + emoji only) | `views/User/SignIn.js:64-79` | Screen readers lose the field name once placeholder clears | `views/User/__tests__/forms.ux.test.js` "username and password controls have programmatic labels" | `aria-label`/visually-hidden `<label>` | 3 |
| 11 | SignIn submit button not disabled while pending | `SignIn.js:81` | Double submit possible | "the submit button is disabled while the request is pending" | `disabled={loadingButton}` | 3 |
| 12 | SignIn: network failure leaves inputs disabled | `SignIn.js:47-49` (`.catch` never resets loading) | Form dead after a network error; reload required | "after a network failure the form is usable again" | `setBtnLoading(false)` in catch | 2 |
| 13 | SignIn error not linked to the field | `SignIn.js:93` | Error is announced (Alert has `role=alert`) but not associated with the password field | "the error message is linked to the password field via aria-describedby" | `id` on Alert, `aria-describedby`/`aria-invalid` on inputs | 4 |
| 14 | SignUp controls placeholder-only | `views/User/SignUp.js:105-148` | Same as #10 for 6 fields | "every sign-up control has a programmatic label" | Add labels | 3 |
| 15 | Contact form card is empty | `views/Contact/Contact.js:32` (`<CardBody></CardBody>`) | Heading promises a form; nothing there | `forms.ux.test.js` "the contact-form card contains a labelled form" | Build the form or remove the card | 3 |

## Verified OK (passing guards, no defect)
Messenger socket: exactly one live socket under StrictMode, all sockets disconnected on unmount/identity change, handlers
registered once, reconnect re-joins public channels, guest mount opens no socket (`contexts/__tests__/MessengerContext.socketLifecycle.test.js`).
Sampler: balanced `home:resample` listener under StrictMode, no crash on rejection, quiet unmount-before-resolve.
ToggleSwitch is a real `role=switch` with checked state; SignIn/SignUp errors use `role=alert`; People/Places/Search show a loader while pending.

## Not covered (follow-up)
Read, Theater, Page and the Home Feed/Community views were not mounted (heavy; Page has existing hook tests, Sampler already has a race test).
`views/_Common/RouteErrorBoundary.js` itself was not created (WP7 asked for it; this pass is tests-only).
