import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { vi } from "vitest";
import TileBoundary from "src/views/Home/tiles/_ds/TileBoundary";
import mainSource from "../Main.js?raw";
import indexSource from "src/index.js?raw";

// ---------------------------------------------------------------------------
// What the app does today (passing): a Home tile that throws is contained.
// ---------------------------------------------------------------------------
describe("existing containment", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("TileBoundary swallows a throwing tile and keeps its siblings rendering", () => {
    const Boom = () => {
      throw new Error("tile exploded");
    };
    render(
      <div>
        <TileBoundary tileKey="a"><Boom /></TileBoundary>
        <TileBoundary tileKey="b"><p>sibling ok</p></TileBoundary>
      </div>,
    );
    expect(screen.getByText("sibling ok")).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Route-level boundary + chunk failure (spec §5 row 15).
// ---------------------------------------------------------------------------
describe("route-level error boundary and lazy-chunk failure", () => {
  it("Main.js wraps the routed content in an error boundary", () => {
    const suspenseAt = mainSource.indexOf("<Suspense");
    expect(suspenseAt).toBeGreaterThan(-1);
    const around = mainSource.slice(Math.max(0, suspenseAt - 400), suspenseAt + 200);
    expect(around).toMatch(/ErrorBoundary/);
  });

  it("a vite:preloadError handler reloads once (guarded) for chunk-load failures", () => {
    expect(mainSource + indexSource).toMatch(/vite:preloadError/);
  });
});
