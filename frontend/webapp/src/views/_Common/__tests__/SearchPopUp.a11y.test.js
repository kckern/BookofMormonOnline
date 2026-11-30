// UX pack A (spec §5 row 6): SearchPopUp.js (the Map/People/Places quick-find popup).
import React, { useState } from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SearchPopUp } from "../SearchPopUp";
import { pressEscape } from "src/test-utils/a11y";

vi.mock("src/models/Utils", () => ({ label: (k) => k }));
vi.mock("../EntityThumb", () => ({ __esModule: true, default: () => null }));

const DATA = {
  a: { slug: "alma", name: "Alma", title: "High priest" },
  b: { slug: "almon", name: "Almon", title: "Another" },
  c: { slug: "amulek", name: "Amulek", title: "Alma's companion" },
};
const FIELDS = { primary: "name", secondary: "title" };
let onSelect;

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Find person</button>
      <SearchPopUp
        preLoadData={DATA} selectItemHandler={onSelect} placeholder="search_people"
        isOpen={open} setIsOpen={setOpen} testFieldNames={FIELDS} assetName="people"
      />
    </>
  );
}

function openAndType(text = "alm") {
  render(<Harness />);
  const trigger = screen.getByRole("button", { name: "Find person" });
  trigger.focus();
  userEvent.click(trigger);
  const input = screen.getByRole("textbox");
  userEvent.type(input, text);
  return { trigger, input };
}

describe("SearchPopUp accessibility", () => {
  beforeEach(() => { onSelect = vi.fn(); });

  it("focuses the search box when opened", () => {
    render(<Harness />);
    userEvent.click(screen.getByRole("button", { name: "Find person" }));
    expect(screen.getByRole("textbox")).toHaveFocus();
  });

  it("typing lists matches; Enter selects the first", () => {
    const { input } = openAndType();
    expect(document.querySelectorAll(".search-result").length).toBe(3);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("alma");
    expect(input).toBeInTheDocument();
  });

  it("ArrowDown moves the selection, Enter selects it", () => {
    openAndType();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("almon");
  });

  it("Esc closes the popup", async () => {
    openAndType();
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
  });

  it("shows empty-state copy for a query with no matches", () => {
    openAndType("zzz");
    expect(screen.getByText("no_results_found")).toBeInTheDocument();
  });

  // KNOWN DEFECT: the input has only a placeholder (SearchPopUp.js:~108) and no <label>/aria-label; placeholders disappear on typing and are not a reliable accessible name.
  it.fails("the search input has a programmatic label", () => {
    render(<Harness />);
    userEvent.click(screen.getByRole("button", { name: "Find person" }));
    const input = screen.getByRole("textbox");
    expect(input.getAttribute("aria-label") || input.getAttribute("aria-labelledby") || input.labels?.length).toBeTruthy();
  });

  // KNOWN DEFECT: popup root is a <div class="card search-popup"> with no role="search" / dialog semantics (SearchPopUp.js:105).
  it.fails("is exposed as a search landmark or dialog", () => {
    render(<Harness />);
    userEvent.click(screen.getByRole("button", { name: "Find person" }));
    expect(document.querySelector("[role='search'], [role='dialog'], search")).not.toBeNull();
  });

  // KNOWN DEFECT: results are plain <div class="search-result" onClick> (SearchPopUp.js:~123): no listbox/option roles, so screen readers hear no results.
  it.fails("results are a listbox of options", () => {
    openAndType();
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getAllByRole("option").length).toBe(3);
  });

  // KNOWN DEFECT: arrow-key selection is visual only (`.selected` class); the input has no aria-activedescendant/aria-controls (SearchPopUp.js:~108).
  it.fails("the input exposes the active result via aria-activedescendant", () => {
    const { input } = openAndType();
    expect(input.getAttribute("aria-activedescendant")).toBeTruthy();
  });

  // KNOWN DEFECT: close "×" is `<div className="close" onClick>` (SearchPopUp.js:~109): not focusable, no name.
  it.fails("the close control is a named button", () => {
    render(<Harness />);
    userEvent.click(screen.getByRole("button", { name: "Find person" }));
    expect(screen.getByRole("button", { name: /close/i })).toBeInTheDocument();
  });

  // KNOWN DEFECT: result count is never announced (no aria-live region, SearchPopUp.js).
  it.fails("announces the number of results via a live region", () => {
    openAndType();
    expect(document.querySelector("[aria-live], [role='status']")).not.toBeNull();
  });

  // KNOWN DEFECT: after Esc/close the input unmounts and focus falls to <body>; it is not returned to the opener (SearchPopUp.js:~46-49).
  it.fails("Esc returns focus to the opener", async () => {
    const { trigger } = openAndType();
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });
});
