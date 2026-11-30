// UX pack A (spec §5 row 10): History source card, breadcrumb and document
// context navigation are keyboard-operable and correctly named.
import React from "react";
import "@testing-library/jest-dom";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import HistorySourceCard from "../HistorySourceCard";
import HistoryBreadcrumb from "../HistoryBreadcrumb";
import DocumentContext from "../ds/DocumentContext";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";

vi.mock("src/models/BoMOnlineAPI", () => ({ __esModule: true, default: vi.fn(), assetUrl: "https://media.example" }));
vi.mock("src/models/Utils", () => ({ isMobile: () => false, label: (k) => k }));

const DOC = {
  slug: "doc-1", id: 42, pages: 1, date: "1830-03-26", source: "Palmyra Freeman",
  document: "The Golden Bible", citation: "Palmyra Freeman, 1830.", teaser: "<p>An early notice.</p>",
};

describe("HistorySourceCard keyboard", () => {
  it("is a button-role Tab stop with a name", () => {
    render(<HistorySourceCard doc={DOC} onOpen={vi.fn()} />);
    userEvent.tab();
    const card = screen.getByRole("button");
    expect(card).toHaveFocus();
    expect(card).toHaveAccessibleName(/Golden Bible|early notice|Palmyra/);
  });

  it("Enter and Space open the doc exactly once each", () => {
    const onOpen = vi.fn();
    render(<HistorySourceCard doc={DOC} onOpen={onOpen} />);
    const card = screen.getByRole("button");
    card.focus();
    userEvent.type(card, "{enter}", { skipClick: true });
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith(DOC);
    userEvent.type(card, "{space}", { skipClick: true });
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("other keys do not open it", () => {
    const onOpen = vi.fn();
    render(<HistorySourceCard doc={DOC} onOpen={onOpen} />);
    const card = screen.getByRole("button");
    card.focus();
    userEvent.type(card, "a", { skipClick: true });
    userEvent.tab();
    expect(onOpen).not.toHaveBeenCalled();
  });

  // KNOWN DEFECT: the whole card is role="button" (HistorySourceCard.jsx:~94) but its teaser/citation are rendered with Parser(), so a link inside (e.g. a source URL in the citation) becomes a focusable <a> nested in a button (axe nested-interactive; screen readers drop the link).
  it.fails("a card whose citation contains a link has no nested interactive", () => {
    const { container } = render(
      <HistorySourceCard doc={{ ...DOC, citation: 'See <a href="https://example.org/x">the source</a>' }} onOpen={vi.fn()} />
    );
    expect(container.querySelectorAll("[role='button'] a, [role='button'] button")).toHaveLength(0);
  });
});

describe("History breadcrumb and document context", () => {
  it("breadcrumb is a labelled nav; History is a link; the section is the current item", () => {
    render(<MemoryRouter><HistoryBreadcrumb sectionKey="reception" /></MemoryRouter>);
    const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(nav).getByRole("link", { name: "History" })).toHaveAttribute("href", "/history");
    expect(within(nav).getByText("Reception History")).toHaveAttribute("aria-current", "page");
  });

  it("document context is a labelled nav with Previous/Next links operable by keyboard", () => {
    const onOpenDoc = vi.fn();
    const doc = { slug: "b", archive: "reception" };
    // seed neighbours through the module cache by resolving the fetch
    BoMOnlineAPI.mockResolvedValue({ history: [
      { slug: "a", archive: "reception", event_year: 1829, seq: 1 },
      { slug: "b", archive: "reception", event_year: 1830, seq: 1 },
      { slug: "c", archive: "reception", event_year: 1831, seq: 1 },
    ] });
    render(<MemoryRouter><DocumentContext doc={doc} onOpenDoc={onOpenDoc} /></MemoryRouter>);
    const nav = screen.getByRole("navigation", { name: "Document location" });
    expect(within(nav).getByRole("link", { name: "History" })).toBeInTheDocument();
    return screen.findByRole("link", { name: /Next/ }).then((next) => {
      next.focus();
      userEvent.type(next, "{enter}", { skipClick: true });
      expect(onOpenDoc).toHaveBeenCalledWith(expect.objectContaining({ slug: "c" }));
      expect(screen.getByRole("link", { name: /Previous/ })).toBeInTheDocument();
    });
  });
});
