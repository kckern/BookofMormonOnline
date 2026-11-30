import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ReactTooltip from "react-tooltip";
import { AppControllerProvider } from "src/contexts/AppControllerContext";
import Relationships from "../Relationships";
import { LIST_CAP } from "../useListCap";

vi.mock("src/models/BoMOnlineAPI", () => ({
  __esModule: true,
  default: vi.fn(() => Promise.resolve({})),
  assetUrl: "https://media.bookofmormon.online",
}));

// 14 rows: two past the cap, so "Show all" has rows to reveal.
const RELATIONS = Array.from({ length: LIST_CAP + 2 }, (_, i) => ({
  relation: "Son of $1",
  person: { slug: `person${i}`, name: `Person${i}`, title: `Title number ${i}` },
}));

const fixture = () => ({
  states: { popUp: { open: false, type: null, ids: [], activeId: null } },
  preLoad: {},
  popUpData: {},
  functions: { setPopUp: vi.fn(), closePopUp: vi.fn() },
});

const wrap = (ui, appController = fixture()) =>
  render(
    <AppControllerProvider appController={appController}>
      <MemoryRouter>{ui}</MemoryRouter>
    </AppControllerProvider>,
  );

/** The tooltip's visible text, without the <style> block react-tooltip injects. */
const tipText = (tip) =>
  [...tip.childNodes].filter((n) => n.nodeName !== "STYLE").map((n) => n.textContent).join("");

const rows = (container) => [...container.querySelectorAll("a.related_row")];

describe("Relationships", () => {
  afterEach(() => vi.restoreAllMocks());

  test("renders nothing for an empty or missing list", () => {
    expect(wrap(<Relationships data={[]} />).container).toBeEmptyDOMElement();
    expect(wrap(<Relationships data={undefined} />).container).toBeEmptyDOMElement();
  });

  test("each row links to the person and carries the title as its tooltip", () => {
    const { container } = wrap(<Relationships data={RELATIONS.slice(0, 3)} />);
    const tip = container.querySelector(".__react_component_tooltip");
    expect(tip).not.toBeNull();
    rows(container).forEach((row, i) => {
      expect(row).toHaveAttribute("href", `/people/person${i}`);
      expect(row).toHaveAttribute("data-tip", `Title number ${i}`);
      expect(row).toHaveAttribute("data-for", tip.id);
    });
  });

  test("hovering a row shows that person's title", () => {
    const { container } = wrap(<Relationships data={RELATIONS.slice(0, 3)} />);
    const tip = container.querySelector(".__react_component_tooltip");
    act(() => {
      fireEvent.mouseEnter(rows(container)[1]);
    });
    expect(tipText(tip)).toBe("Title number 1");
  });

  test("rows revealed by 'Show all' get a tooltip too", () => {
    const rebuild = vi.spyOn(ReactTooltip, "rebuild");
    const { container } = wrap(<Relationships data={RELATIONS} />);
    expect(rows(container)).toHaveLength(LIST_CAP);
    rebuild.mockClear();

    fireEvent.click(screen.getByRole("button", { name: `Show all ${RELATIONS.length}` }));
    expect(rows(container)).toHaveLength(RELATIONS.length);
    expect(rebuild).toHaveBeenCalled();

    const tip = container.querySelector(".__react_component_tooltip");
    act(() => {
      fireEvent.mouseEnter(rows(container)[LIST_CAP + 1]);
    });
    expect(tipText(tip)).toBe(`Title number ${LIST_CAP + 1}`);
  });

  test("two instances on screen (popup over a person page) use distinct tooltip ids", () => {
    const { container } = wrap(
      <>
        <div className="page"><Relationships data={RELATIONS.slice(0, 2)} /></div>
        <div className="popup"><Relationships data={RELATIONS.slice(2, 4)} /></div>
      </>,
    );
    const ids = [...container.querySelectorAll(".__react_component_tooltip")].map((t) => t.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    const pageRow = container.querySelector(".page a.related_row");
    const popupRow = container.querySelector(".popup a.related_row");
    expect(pageRow.getAttribute("data-for")).toBe(ids[0]);
    expect(popupRow.getAttribute("data-for")).toBe(ids[1]);
  });

  test("a plain click opens the person popup; a modified click falls through", () => {
    const appController = fixture();
    const { container } = wrap(<Relationships data={RELATIONS.slice(0, 1)} />, appController);
    const row = rows(container)[0];

    fireEvent.click(row, { button: 0, ctrlKey: true });
    expect(appController.functions.setPopUp).not.toHaveBeenCalled();

    fireEvent.click(row, { button: 0 });
    expect(appController.functions.setPopUp).toHaveBeenCalledWith({
      type: "people",
      ids: ["person0"],
      underSlug: "people",
    });
  });
});
