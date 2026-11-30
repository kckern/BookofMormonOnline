import { vi } from "vitest";
// Shared fixtures + render harness for the WitnessLifeHeatmap tests (split across two files so
// neither exceeds vitest's 60 s worker RPC window). Kept outside __tests__ so it is not collected.
import React from "react";
import { render } from "@testing-library/react";
import WitnessLifeHeatmap from "../WitnessLifeHeatmap";


/**
 * Render harness for the heatmap. Decisions later tasks (5-9) inherit:
 *
 * 1. The real component is rendered, not a stub — this file exists to test the
 *    grid itself. It draws 12 rows x one column per year. Task 8 bounds the grid
 *    at the witness's death year rather than the latest composition year, so
 *    WHITMER's default axis (1829-1888) is ~720 cells, not the ~1300 it was
 *    before that task (1829-1940). Still fine in jsdom, and
 *    `container.querySelectorAll` remains the right tool for cell-level
 *    assertions over role-based queries.
 *
 * 2. jsdom has no ResizeObserver, so the width effect bails and `wrapperWidth`
 *    stays 0. Consequence: `shouldCompress` is always false here and every year
 *    gets its own column. Any test about compressed columns has to stub
 *    ResizeObserver first.
 *
 * 3. Fixtures set `archive: 'witnesses'` explicitly. compositionDate dispatches
 *    on that field (see witnessSources' DATE_STRATEGY); an absent archive falls
 *    back to the same 'event' strategy today, so these rows would behave
 *    identically without it, but pinning it documents which archive's rules are
 *    under test and survives a change to the fallback.
 */

export const WHITMER = {
    slug: "david-whitmer", name: "David Whitmer",
    birthday: "1805-01-07", deathday: "1888-01-25", excommunication: "1838-04-13",
};

/**
 * Four rows in the shapes the archive actually produces. `date` is populated
 * with the real corrupt values so the tests below prove it is never read — a
 * fixture that simply omitted `date` would pass even if the component still
 * consumed it.
 */
export const sources = [
    // month-precise: event_date describes the composition year
    { slug: "a", archive: "witnesses", year: 1885, date: "1885-06-28", event_year: 1885, event_date: "1885-06-28" },
    // year-only: no event_date to take a month from
    { slug: "b", archive: "witnesses", year: 1886, date: "1886", event_year: 1886, event_date: null },
    // year-only composition that recounts an earlier, month-precise occasion (the Moyle shape)
    { slug: "c", archive: "witnesses", year: 1940, date: "1885-06-28", event_year: 1885, event_date: "1885-06-28" },
    // month-precise, but `date` holds a modern reprint year (the Case B shape)
    { slug: "d", archive: "witnesses", year: 1918, date: "2003", event_year: 1918, event_date: "1918-04-25" },
];

export const setup = (props = {}) => render(
    <WitnessLifeHeatmap witness={WHITMER} sources={sources}
        selectedYearMonth={null} onSelectYearMonth={vi.fn()} {...props} />
);

