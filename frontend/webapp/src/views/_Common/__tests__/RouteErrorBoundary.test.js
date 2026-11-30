import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Link, Routes, Route } from "react-router-dom";
import RouteErrorBoundary from "../RouteErrorBoundary";

const Boom = () => { throw new Error("render crash"); };

const mount = () => render(
  <MemoryRouter initialEntries={["/boom"]}>
    <nav><Link to="/ok">go ok</Link></nav>
    <RouteErrorBoundary>
      <Routes>
        <Route path="/boom" element={<Boom />} />
        <Route path="/ok" element={<h1>Fine page</h1>} />
      </Routes>
    </RouteErrorBoundary>
  </MemoryRouter>
);

beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

it("a view that throws shows an announced message, and the shell outside the boundary survives", () => {
  mount();
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /reload/i })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "go ok" })).toBeInTheDocument();
});

it("navigating to another route clears the error", () => {
  mount();
  userEvent.click(screen.getByRole("link", { name: "go ok" }));
  expect(screen.getByRole("heading", { name: "Fine page" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
