// UX pack A (spec §5 row 7): BottomNav.js + MobileMenu.js navigation semantics.
import React from "react";
import "@testing-library/jest-dom";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { BottomMenu } from "../BottomNav";
import MobileMenu from "../MobileMenu";

vi.mock("src/models/Utils", () => ({ label: (k) => k, isMobile: () => true }));
vi.mock("../discoverLabel", () => ({ discoverLabel: () => "Discover" }));
vi.mock("../../../models/featureFlags", () => ({ isMessengerNavigationEnabled: () => false }));
vi.mock("../Sidebar", () => ({
  loadMenu: () => [
    { slug: "home", jsx: <span>home</span> },
    { slug: "read", jsx: <span>Read</span> },
    { slug: "people", jsx: <span>People</span> },
  ],
  MenuItem: ({ labelKey }) => <span>{labelKey}</span>,
}));
vi.mock("src/contexts/AppControllerContext", () => ({
  useAppController: () => ({ states: { studyGroup: { studyModeOn: false, groupList: {} }, popUp: {} }, functions: {} }),
}));

function renderBottom(path = "/study") {
  window.history.pushState({}, "", path);
  return render(<MemoryRouter initialEntries={[path]}><BottomMenu /></MemoryRouter>);
}

describe("BottomMenu semantics", () => {
  it("every item is a link with a visible text name", () => {
    renderBottom();
    const links = screen.getAllByRole("link");
    expect(links.length).toBeGreaterThanOrEqual(4);
    links.forEach((a) => expect(a).toHaveAccessibleName(/\S/));
  });

  // KNOWN DEFECT: the bar is `<div className="bottom-nav">` (BottomNav.js:~93): no <nav> landmark, so screen-reader users cannot jump to it.
  it.fails("is a nav landmark with an accessible label", () => {
    renderBottom();
    expect(screen.getByRole("navigation", { name: /\S/ })).toBeInTheDocument();
  });

  // KNOWN DEFECT: the active item is shown only by the `.active` CSS class (BottomNav.js:~98); no aria-current="page".
  it.fails("marks exactly the current item with aria-current", () => {
    const { container } = renderBottom("/study");
    const current = container.querySelectorAll("[aria-current]");
    expect(current.length).toBe(1);
    expect(current[0].getAttribute("aria-current")).toBe("page");
  });
});

describe("MobileMenu semantics", () => {
  const renderMenu = () => render(<MemoryRouter><MobileMenu /></MemoryRouter>);

  it("has a heading and absolute links, each with a name", () => {
    renderMenu();
    expect(screen.getByRole("heading")).toBeInTheDocument();
    const links = screen.getAllByRole("link");
    links.forEach((a) => {
      expect(a).toHaveAccessibleName(/\S/);
      expect(a.getAttribute("href")).toMatch(/^\//);
    });
    expect(within(document.body).getByRole("link", { name: "Read" })).toHaveAttribute("href", "/read");
  });

  // KNOWN DEFECT: the link list is `<div className="mobilemenu">` (MobileMenu.js:12): no <nav aria-label> landmark.
  it.fails("link group is a labelled nav landmark", () => {
    renderMenu();
    expect(screen.getByRole("navigation", { name: /\S/ })).toBeInTheDocument();
  });
});
