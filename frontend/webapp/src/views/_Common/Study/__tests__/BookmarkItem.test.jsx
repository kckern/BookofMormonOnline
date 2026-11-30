import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { Dropdown, DropdownMenu } from "reactstrap";

vi.mock("src/models/Utils", async (orig) => ({ ...(await orig()), label: (k) => k }));
import { BookmarkItem } from "../StudyGroupBar";

const where = () => {
  const l = useLocation();
  return <div data-testid="where">{l.pathname}</div>;
};
const bm = { slug: "alma/32", pagetitle: "Alma", heading: "Faith", latest: 0 };
const setup = (start, props) =>
  render(
    <MemoryRouter initialEntries={start}>
      <Routes>
        <Route path="*" element={<><Dropdown isOpen toggle={() => {}}><DropdownMenu><BookmarkItem bookmark={bm} {...props} /></DropdownMenu></Dropdown>{React.createElement(where)}</>} />
      </Routes>
    </MemoryRouter>
  );

test("renders an absolute link to the bookmark slug", () => {
  setup(["/read/1-nephi/1"], { current: true });
  expect(screen.getByRole("link")).toHaveAttribute("href", "/alma/32");
});

test.each([["different page", "/read/1-nephi/1"], ["same page", "/alma/32"], ["nested page", "/study/group/x/y"]])(
  "click navigates once to /alma/32 from a %s with no extra history entry",
  (_n, start) => {
    const { container } = setup([start], { current: true });
    fireEvent.click(screen.getByRole("link"));
    expect(screen.getByTestId("where")).toHaveTextContent("/alma/32");
    expect(container.querySelectorAll("a")).toHaveLength(1);
  }
);

test("shows 'last studied' variant with heading when not current", () => {
  setup(["/"], { current: false });
  expect(screen.getByText("last_studied:")).toBeInTheDocument();
  expect(screen.getByText("Faith")).toHaveClass("heading");
});
