// THE routes table (spec 3.4). One entry per route id; the id names the fixture set
// (fixtures/sets/<id>.json) and the baseline rows. `ready` selectors live ONLY here, so a view
// redesign breaks one file and fails fast with exit 2. Verified against the DOM 2026-11-30.
// Erasable TS only: bin/*.mjs import this file directly.
import type { ProjectId } from "./matrix.ts";

export interface UxRoute {
  id: string;
  path: string;
  /** CSS selector that must become visible; the page is "hydrated" when it does. */
  ready: string;
  /** Fixture set names, in override order. "core" = startup queries; "synthetic/<n>" = hand-written. */
  fixtures: string[];
  budgets?: { cls?: number | "skip"; axeExtra?: string[] };
  flags?: {
    clock?: boolean;
    mask?: string[];
    gridShape?: boolean;
    media?: "stub";
    projects?: ProjectId[];
    states?: ("loading" | "empty" | "error")[] | "none";
    statesReason?: string;
  };
  tags?: ("pr" | "nightly")[];
}

const NO_STATES = "state variants arrive with WP8 (states.spec.ts); lint requires an explicit reason until then";

const r = (route: UxRoute): UxRoute => ({
  ...route,
  flags: { states: "none", statesReason: NO_STATES, ...route.flags },
});

export const ROUTES: UxRoute[] = [
  r({ id: "frontdoor", path: "/", ready: ".tile", fixtures: ["core", "frontdoor", "synthetic/community-feed", "synthetic/study-guest"], budgets: { cls: 0.1 }, flags: { clock: true } }),
  r({ id: "read-1-nephi-1", path: "/read/1-nephi-1", ready: '.read-content [class*="verse_"]', fixtures: ["core", "read-1-nephi-1"] }),
  r({ id: "people", path: "/people", ready: ".personCard", fixtures: ["core", "people"] }),
  r({ id: "places", path: "/places", ready: ".PlaceList .card", fixtures: ["core", "places"] }),
  r({ id: "contents", path: "/contents", ready: ".table-of-content .card-body", fixtures: ["core", "contents"] }),
  r({ id: "about", path: "/about", ready: ".about .card-body", fixtures: ["core", "about"] }),
  r({ id: "search-faith", path: "/search/faith", ready: ".search .resultItem", fixtures: ["core", "search-faith"] }),
  // History: the PAGES list of scripts/history-audit/layout-check.mjs (superseded by WP4).
  r({ id: "history-hub", path: "/history", ready: ".historyHub-grid .historyCard", fixtures: ["core", "history-hub"], budgets: { cls: 0.1 } }),
  r({ id: "history-lost-116-pages", path: "/history/lost-116-pages", ready: ".historySourceCard", fixtures: ["core", "history-lost-116-pages"], budgets: { cls: 0.1 }, flags: { gridShape: true } }),
  r({ id: "history-translation", path: "/history/translation", ready: ".historySourceCard", fixtures: ["core", "history-translation"], budgets: { cls: 0.1 }, flags: { gridShape: true } }),
  // history-reception-1835 omitted: the page filters a 580-document `history` response by year client-side (1 MB fixture, over the 400 KB set budget); truncating it empties the page on phones.
  r({ id: "history-joseph-smith", path: "/history/joseph-smith", ready: ".historySourceCard", fixtures: ["core", "history-joseph-smith"], budgets: { cls: 0.1 }, flags: { gridShape: true } }),
  r({ id: "history-witnesses", path: "/history/witnesses", ready: ".witness", fixtures: ["core", "history-witnesses"], budgets: { cls: 0.1 } }),
  r({ id: "history-witness-david-whitmer", path: "/history/witnesses/david-whitmer", ready: ".historySourceCard", fixtures: ["core", "history-witness-david-whitmer"], budgets: { cls: 0.1 } }),
  // history-1820s-ny-pa omitted: flag history1820s is dark in production builds (HistoryRedirect), so `vite preview` redirects to /history.
];

export const ROUTE_IDS = ROUTES.map((x) => x.id);
