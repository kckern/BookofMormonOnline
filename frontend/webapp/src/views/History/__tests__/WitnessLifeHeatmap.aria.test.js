import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import WitnessLifeHeatmap from "../WitnessLifeHeatmap";
import { WHITMER, sources, setup } from "../testkit/heatmapKit";

describe("ARIA grid conformance: role=row, roving tabindex, arrow-key navigation", () => {
  // A "plus" of five clickable cells around a June-1850 center, spread across three
  // adjacent years and three adjacent months, so Left/Right (year/column movement) and
  // Up/Down (month/row movement) each have an unambiguous, distinct target to land on.
  // No deathday, so nothing here is posthumous and the axis runs to the latest
  // composition year (1851) -- HEATMAP_START_YEAR (1829) is always the axis start, so
  // year Y sits at column index (Y - 1829) in the (uncompressed, jsdom has no
  // ResizeObserver -- see this file's header comment) displayColumns array.
  const CROSS_WITNESS = { slug: "cross", name: "Cross Witness", birthday: "1800-01-01", deathday: null, excommunication: null };
  const crossSources = [
    { slug: "up", archive: "witnesses", year: 1850, event_year: 1850, event_date: "1850-05-10" },     // May 1850   (mi=4)
    { slug: "left", archive: "witnesses", year: 1849, event_year: 1849, event_date: "1849-06-10" },   // Jun 1849   (ci-1)
    { slug: "center", archive: "witnesses", year: 1850, event_year: 1850, event_date: "1850-06-10" }, // Jun 1850   (mi=5, ci=21)
    { slug: "right", archive: "witnesses", year: 1851, event_year: 1851, event_date: "1851-06-10" },  // Jun 1851   (ci+1)
    { slug: "down", archive: "witnesses", year: 1850, event_year: 1850, event_date: "1850-07-10" },   // Jul 1850   (mi=6)
  ];
  const crossSetup = (props = {}) => render(
    <WitnessLifeHeatmap witness={CROSS_WITNESS} sources={crossSources}
      selectedYearMonth={null} onSelectYearMonth={vi.fn()} {...props} />
  );
  const cellNamed = (re) => screen.getByRole("gridcell", { name: re });

  it("wraps each month's cells in exactly 12 role=row elements, one per month", () => {
    // Deliberately no assertion on the row's own accessible name: role="row" doesn't
    // require one (Task 7b exists to satisfy gridcell's need for a row ANCESTOR, not a
    // NAMED one), and every cell's own label already states the month -- a named row
    // would just double-announce it on every vertical arrow move. What matters here is
    // structural: exactly 12 rows, each scoped to that month's own cells.
    const { container } = crossSetup();
    const rows = container.querySelectorAll(".witness-life-heatmap-grid [role='row']");
    expect(rows).toHaveLength(12);
    // June is month index 5 (0-based) -- its row contains the left/center/right cells.
    const juneRow = rows[5];
    expect(juneRow.querySelector(".cell.is-clickable[aria-label^='June 1849']")).toBeTruthy();
    expect(juneRow.querySelector(".cell.is-clickable[aria-label^='June 1850']")).toBeTruthy();
    expect(juneRow.querySelector(".cell.is-clickable[aria-label^='June 1851']")).toBeTruthy();
    // and each row actually contains that month's cells, not some other month's
    const mayRow = rows[4];
    expect(mayRow.querySelector(".cell.is-clickable[aria-label^='May 1850']")).toBeTruthy();
    expect(mayRow.querySelector(".cell[aria-label^='June']")).toBeNull();
  });

  it("only one clickable cell has tabindex 0 at a time; every other clickable cell has -1", () => {
    const { container } = crossSetup();
    const clickable = [...container.querySelectorAll(".cell.is-clickable")];
    expect(clickable.length).toBe(5); // sanity: all five fixture sources drew a cell
    const zeroes = clickable.filter(c => c.getAttribute("tabindex") === "0");
    const minusOnes = clickable.filter(c => c.getAttribute("tabindex") === "-1");
    expect(zeroes).toHaveLength(1);
    expect(minusOnes).toHaveLength(clickable.length - 1);
  });

  it("Tab from outside the grid lands on exactly one cell, not on all of them", () => {
    render(
      <div>
        <button>before</button>
        <WitnessLifeHeatmap witness={CROSS_WITNESS} sources={crossSources}
          selectedYearMonth={null} onSelectYearMonth={vi.fn()} />
      </div>
    );
    screen.getByText("before").focus();
    userEvent.tab();
    // This witness's grid spans many empty years (birth 1800, sources only 1849-1851),
    // so the compress-toggle switch -- a later dev addition, not part of the grid --
    // renders before it and is the first tabbable thing after "before".
    expect(document.activeElement.type).toBe("checkbox");
    userEvent.tab();
    const focused = document.activeElement;
    expect(focused.getAttribute("role")).toBe("gridcell");
    expect(focused.getAttribute("tabindex")).toBe("0");
    const others = [...document.querySelectorAll(".cell.is-clickable")].filter(c => c !== focused);
    expect(others.length).toBeGreaterThan(0); // sanity: there were other clickable cells to skip
    others.forEach(c => expect(c.getAttribute("tabindex")).toBe("-1"));
  });

  it("ArrowRight moves focus to the next clickable cell in the same row (a later year)", () => {
    crossSetup();
    const center = cellNamed(/^June 1850/);
    center.focus();
    fireEvent.keyDown(center, { key: "ArrowRight" });
    expect(cellNamed(/^June 1851/)).toHaveFocus();
  });

  it("ArrowLeft moves focus to the previous clickable cell in the same row (an earlier year)", () => {
    crossSetup();
    const center = cellNamed(/^June 1850/);
    center.focus();
    fireEvent.keyDown(center, { key: "ArrowLeft" });
    expect(cellNamed(/^June 1849/)).toHaveFocus();
  });

  it("ArrowUp moves focus to the previous clickable cell in the same column (an earlier month)", () => {
    crossSetup();
    const center = cellNamed(/^June 1850/);
    center.focus();
    fireEvent.keyDown(center, { key: "ArrowUp" });
    expect(cellNamed(/^May 1850/)).toHaveFocus();
  });

  it("ArrowDown moves focus to the next clickable cell in the same column (a later month)", () => {
    crossSetup();
    const center = cellNamed(/^June 1850/);
    center.focus();
    fireEvent.keyDown(center, { key: "ArrowDown" });
    expect(cellNamed(/^July 1850/)).toHaveFocus();
  });

  it("moves the roving tabindex to the newly-focused cell after an arrow key", () => {
    const { container } = crossSetup();
    const center = cellNamed(/^June 1850/);
    center.focus();
    fireEvent.keyDown(center, { key: "ArrowRight" });
    const right = cellNamed(/^June 1851/);
    expect(right.getAttribute("tabindex")).toBe("0");
    expect(center.getAttribute("tabindex")).toBe("-1");
    const clickable = [...container.querySelectorAll(".cell.is-clickable")];
    expect(clickable.filter(c => c.getAttribute("tabindex") === "0")).toHaveLength(1);
  });

  it("moves the roving tabindex to a cell reached by click, not just by arrow key", () => {
    // Raw `.click()`/`fireEvent.click` do NOT trigger `onFocus` in jsdom -- only
    // `userEvent.click` simulates the real browser behavior of a mousedown/mouseup on a
    // focusable element also moving focus. That distinction matters here: click-then-focus
    // is exactly the mechanism that could move the roving tab stop somewhere a keyboard user
    // never asked to go, so it needs its own direct test rather than trusting the arrow-key
    // coverage above to stand in for it.
    const { container } = crossSetup();
    const center = cellNamed(/^June 1850/);
    // React 18 batches updates that originate outside React's event system, so
    // a raw .focus() (and user-event v12's sync click) no longer flushes before
    // the next line. act() restores the flush. See
    // docs/specs/2026-09-24-react-18-upgrade.md §6.
    act(() => center.focus());
    expect(center.getAttribute("tabindex")).toBe("0");

    const right = cellNamed(/^June 1851/);
    expect(right.getAttribute("tabindex")).toBe("-1");
    act(() => userEvent.click(right));
    expect(right.getAttribute("tabindex")).toBe("0");
    expect(center.getAttribute("tabindex")).toBe("-1");
    const clickable = [...container.querySelectorAll(".cell.is-clickable")];
    expect(clickable.filter(c => c.getAttribute("tabindex") === "0")).toHaveLength(1);
  });

  it("composes with the existing focus/hover split: arrow-focusing a cell updates the detail panel", () => {
    // Confirms the arrow-key .focus() call fires the same onFocus handler a Tab or click
    // would, so the hover/detail panel tracks keyboard arrow navigation, not just Tab/click.
    const { container } = crossSetup();
    const center = cellNamed(/^June 1850/);
    center.focus();
    fireEvent.keyDown(center, { key: "ArrowDown" });
    const hover = container.querySelector(".witness-life-heatmap-hover");
    expect(hover.textContent).toMatch(/July 1850/);
  });

  it("stays put at a row edge (no cell further right) without crashing or selecting", () => {
    const onSelect = vi.fn();
    crossSetup({ onSelectYearMonth: onSelect });
    const right = cellNamed(/^June 1851/); // rightmost clickable cell in the June row
    right.focus();
    fireEvent.keyDown(right, { key: "ArrowRight" });
    expect(right).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("Home/End jump to the first/last clickable cell in the row", () => {
    crossSetup();
    const center = cellNamed(/^June 1850/);
    center.focus();
    fireEvent.keyDown(center, { key: "End" });
    expect(cellNamed(/^June 1851/)).toHaveFocus();
    fireEvent.keyDown(cellNamed(/^June 1851/), { key: "Home" });
    expect(cellNamed(/^June 1849/)).toHaveFocus();
  });

  it("arrow keys never activate a cell -- only Enter/Space call onSelectYearMonth", () => {
    const onSelect = vi.fn();
    crossSetup({ onSelectYearMonth: onSelect });
    const center = cellNamed(/^June 1850/);
    center.focus();
    fireEvent.keyDown(center, { key: "ArrowRight" });
    fireEvent.keyDown(cellNamed(/^June 1851/), { key: "ArrowLeft" });
    fireEvent.keyDown(cellNamed(/^June 1850/), { key: "ArrowUp" });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("falls back to a different roving cell gracefully when the previous one stops being clickable", () => {
    // Simulates what a resize-driven compression change or a data refresh could do to the
    // "current" cell: it disappears from the clickable set entirely. The grid must not be
    // left with zero tab stops (Tab-in from outside would then skip the grid altogether).
    const { container, rerender } = render(
      <WitnessLifeHeatmap witness={CROSS_WITNESS} sources={crossSources}
        selectedYearMonth={null} onSelectYearMonth={vi.fn()} />
    );
    const center = screen.getByRole("gridcell", { name: /^June 1850/ });
    // React 18 batches updates that originate outside React's event system, so
    // a raw .focus() (and user-event v12's sync click) no longer flushes before
    // the next line. act() restores the flush. See
    // docs/specs/2026-09-24-react-18-upgrade.md §6.
    act(() => center.focus());
    expect(center.getAttribute("tabindex")).toBe("0");

    rerender(
      <WitnessLifeHeatmap witness={CROSS_WITNESS}
        sources={crossSources.filter(s => s.slug !== "center")}
        selectedYearMonth={null} onSelectYearMonth={vi.fn()} />
    );
    const clickable = [...container.querySelectorAll(".cell.is-clickable")];
    expect(clickable.length).toBeGreaterThan(0); // sanity: still cells to fall back to
    expect(clickable.filter(c => c.getAttribute("tabindex") === "0")).toHaveLength(1);
    const formerCenter = container.querySelector(".cell[aria-label^='June 1850']");
    expect(formerCenter.classList.contains("is-clickable")).toBe(false);
    expect(formerCenter.getAttribute("tabindex")).toBeNull();
  });

  it("renders with no crash and no tab stop when the grid has zero clickable cells", () => {
    const { container } = render(
      <WitnessLifeHeatmap witness={CROSS_WITNESS} sources={[]}
        selectedYearMonth={null} onSelectYearMonth={vi.fn()} />
    );
    expect(container.querySelectorAll(".cell.is-clickable")).toHaveLength(0);
    const anyZero = [...container.querySelectorAll(".cell")].some(c => c.getAttribute("tabindex") === "0");
    expect(anyZero).toBe(false);
  });

  it("gives compressed-run cells a gridcell role and a real, matching label", () => {
    const originalRO = global.ResizeObserver;
    global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    const rectSpy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      width: 300, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON() {},
    });
    try {
      const { container } = setup(); // the WHITMER default fixture, which compresses at 300px
      const compressedCell = container.querySelector(".cell.era-compressed");
      expect(compressedCell).toBeTruthy(); // sanity: compression is actually active
      expect(compressedCell.getAttribute("role")).toBe("gridcell");
      const label = compressedCell.getAttribute("aria-label");
      // Checks the arithmetic, not just the shape: a regex matching "\d+ empty years
      // compressed" would still pass under an off-by-one (e.g. endYear - startYear with
      // no + 1), since any non-negative integer satisfies \d+. Extract the three numbers
      // and assert the count is actually (end - start + 1), and that start <= end.
      const m = label.match(/^(\d{4})–(\d{4}), (\d+) empty years compressed$/);
      expect(m).toBeTruthy();
      const [, startYear, endYear, count] = m.map(Number);
      expect(startYear).toBeLessThanOrEqual(endYear);
      expect(count).toBe(endYear - startYear + 1);
      // Not part of the interactive/roving/arrow-key model: no click handler, nothing to
      // activate -- see this file's docblock comment on `clickableKeys` for the rationale.
      expect(compressedCell.getAttribute("tabindex")).toBeNull();
    } finally {
      rectSpy.mockRestore();
      global.ResizeObserver = originalRO;
    }
  });
});
