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
