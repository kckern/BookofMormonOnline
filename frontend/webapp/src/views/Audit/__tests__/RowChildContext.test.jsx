import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";

vi.mock("src/models/BoMOnlineAPI", () => ({ default: vi.fn(), assetUrl: "https://assets.test", ApiBaseUrl: "https://api.test" }));
vi.mock("src/models/Utils", async (orig) => ({ ...(await orig()), label: (k) => k }));
import { RowChildContext } from "../Audit";

const people = [{ slug: "lehi1", name: "Lehi", title: null, slug_count: 4 }];

test("shows the section, same-row siblings (with their kind) and the section's people", () => {
  render(
    <RowChildContext
      kind="Synopsis"
      content={{
        section_title: "The Vision",
        passage: ["He saw a pillar of fire."],
        row_siblings: [{ kind: "Connection", text: "Colonization" }, { kind: "Capsulation", text: "Nephi is shown a vision" }],
        section_people: people,
      }}
    />
  );
  expect(screen.getByText("Synopsis in section")).toBeInTheDocument();
  expect(screen.getByText("The Vision")).toBeInTheDocument();
  expect(screen.getByText("Passage")).toBeInTheDocument();
  expect(screen.getByText("He saw a pillar of fire.")).toBeInTheDocument();
  expect(screen.getByText("Connection:")).toBeInTheDocument();
  expect(screen.getByText(/Nephi is shown a vision/)).toBeInTheDocument();
  expect(screen.getByText("Section People")).toBeInTheDocument();
});

test("renders nothing (no raw JSON) when the context is empty", () => {
  const { container } = render(<RowChildContext kind="Capsulation" content={{ row_siblings: [], section_people: [] }} />);
  expect(container).toBeEmptyDOMElement();
});

test("works with only a title (item alone on its row, section has no people)", () => {
  render(<RowChildContext kind="Connection" content={{ section_title: "Alone" }} />);
  expect(screen.getByText("Alone")).toBeInTheDocument();
  expect(screen.queryByText("Same row")).toBeNull();
  expect(screen.queryByText("Section People")).toBeNull();
});

import { countsByKey, RevisionBadge } from "../Audit";

describe("Needs Revision counter", () => {
  const counts = countsByKey([
    { table: "bom_people", refkey: "name", total: 120, needsRevision: 7, unaudited: 40 },
    { table: "bom_places", refkey: "name", total: 80, needsRevision: 0, unaudited: 10 },
  ]);
  test("keys counts by table:refkey and tolerates junk", () => {
    expect(counts["bom_people:name"].needsRevision).toBe(7);
    expect(countsByKey(undefined)).toEqual({});
    expect(countsByKey({ error: "x" })).toEqual({});
  });
  test("pill shows the number with a readable tooltip; hidden at zero or unknown", () => {
    const { container, rerender } = render(<RevisionBadge counts={counts} type={{ table: "bom_people", refkey: "name" }} />);
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(container.querySelector(".audit-count")).toHaveAttribute("title", "7 flagged of 120 (40 not yet reviewed)");
    rerender(<RevisionBadge counts={counts} type={{ table: "bom_places", refkey: "name" }} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<RevisionBadge counts={counts} type={{ table: "bom_map", refkey: "desc" }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
